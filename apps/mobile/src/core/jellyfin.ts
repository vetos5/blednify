import { serverFetch } from './server-route';
/**
 * Jellyfin servers (music libraries only).
 *
 * The app talks to a server through Blednify's own read API (docs/API.md). For a Jellyfin server, `apiGet` hands the same
 * Blednify paths to `jellyfinGet`, which answers them from the Jellyfin API and returns the same JSON shapes, exactly as
 * subsonic.ts does for Navidrome. Stream and cover URLs carry the access token in the query (jellyfin-pure.ts), so media
 * elements and Android Auto need no headers.
 *
 * Playlists are read-only here (`/api/server-playlists`), like a Navidrome server's. Not available on a Jellyfin server:
 * Admin mode, playlist imports, the encrypted library backup, share links and stats sync, which are Blednify-server
 * features. Likes, plays and now-playing are synced by jellyfin-sync.ts.
 */
import type { ApiHealth, ApiPage, ApiSearch } from './api';
import {
  JellyfinError,
  NOT_JELLYFIN_MESSAGE,
  NO_MUSIC_MESSAGE,
  albumSongsPath,
  albumsPath,
  artistAlbumsPath,
  artistSongsPath,
  artistsPath,
  authorizationHeader,
  byIdsPath,
  favouritesPath,
  isJellyfinId,
  jellyfinIds,
  mapAlbum,
  mapArtist,
  mapLyrics,
  mapPlaylist,
  mapPlaylistDetail,
  mapSong,
  musicLibraryIds,
  parsePublicInfo,
  playlistSongsPath,
  playlistsPath,
  queryOf,
  songsPath,
  statusMessage,
  viewsPath,
  type ClientInfo,
  type JellyfinAuth,
  type JfItem,
  type JfList,
  type JfLyrics,
} from './jellyfin-pure';
import type { Lyrics } from './lyrics-pure';
import { splitPath } from './subsonic';
import { msg } from '@/i18n';

export * from './jellyfin-pure';

const MAX_PAGE = 500;

// --- Transport -------------------------------------------------------------------------------------

let clientInfo: ClientInfo = { device: 'Blednify', version: '0' };
/** What this install calls itself in Jellyfin's Devices list (set once at start-up, see startup.ts). */
export function setJellyfinClientInfo(info: ClientInfo): void {
  clientInfo = info;
}
export const getJellyfinClientInfo = (): ClientInfo => clientInfo;

export type JellyfinCall = <T = unknown>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown, opts?: { login?: boolean }) => Promise<T>;

/** A Jellyfin API caller for one server; `signal` is the caller's (apiGet's timeout). Throws JellyfinError for a refusal. */
export function jellyfinClient(base: string, auth: { deviceId: string; token?: string }, signal?: AbortSignal, fetchImpl: typeof fetch = fetch): JellyfinCall {
  return async <T,>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown, opts: { login?: boolean } = {}): Promise<T> => {
    const headers: Record<string, string> = { Accept: 'application/json', Authorization: authorizationHeader(clientInfo, auth) };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetchImpl(`${base}${path}`, { method, signal, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    if (!res.ok) throw new JellyfinError(statusMessage(res.status, opts.login), res.status);
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    if (!text) return undefined as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new JellyfinError(NOT_JELLYFIN_MESSAGE, null, 'not-jellyfin');
    }
  };
}

// --- Libraries ---------------------------------------------------------------------------------------

const LIBRARY_TTL_MS = 10 * 60_000;
const libraryCache = new Map<string, { at: number; ids: string[] }>();

/** The ids of the account's music libraries, remembered for ten minutes (`fresh` asks again). Throws `no-music` when none. */
export async function musicLibraries(call: JellyfinCall, key: string, userId: string, fresh = false): Promise<string[]> {
  const hit = libraryCache.get(key);
  if (hit && !fresh && Date.now() - hit.at < LIBRARY_TTL_MS) return hit.ids;
  const ids = musicLibraryIds(await call<JfList>('GET', viewsPath(userId)));
  if (!ids.length) {
    libraryCache.delete(key);
    throw new JellyfinError(NO_MUSIC_MESSAGE, null, 'no-music');
  }
  libraryCache.set(key, { at: Date.now(), ids });
  return ids;
}

/** Forgets the remembered libraries (a new login or server). */
export const forgetLibraries = (): void => libraryCache.clear();

// --- Blednify paths answered from Jellyfin -------------------------------------------------------

const items = (l: JfList | undefined): JfItem[] => l?.Items ?? [];
/**
 * A page of a list. `total` is the server's own count, never less than what the page already holds: Jellyfin 10.10's
 * `/Artists` counts one fewer than it returns (a 64-artist page said 63), and a total below the items seen would end the
 * paging a song early. When it is below what was returned and the page is full, one more page is asked (an empty page ends it).
 */
const page = <T,>(list: JfList | undefined, mapped: T[], limit: number, offset: number): ApiPage<T> => {
  const seen = offset + mapped.length;
  const said = list?.TotalRecordCount ?? seen;
  return { items: mapped, total: said >= seen ? said : mapped.length >= limit ? seen + 1 : seen, limit, offset };
};

/** Every favourite song (paged), for the likes sync. */
export async function fetchFavourites(call: JellyfinCall, key: string, userId: string): Promise<JfItem[]> {
  const libraries = await musicLibraries(call, key, userId);
  const out: JfItem[] = [];
  for (let offset = 0; ; offset += MAX_PAGE) {
    const r = await call<JfList>('GET', favouritesPath({ userId, libraries }, offset, MAX_PAGE));
    const got = items(r);
    out.push(...got);
    if (got.length < MAX_PAGE || (r?.TotalRecordCount !== undefined && out.length >= r.TotalRecordCount)) return out;
  }
}

/**
 * Answers a Blednify GET path (`/api/...`) from a Jellyfin server. Unknown or write-only paths fail with 404, which the
 * app already treats as "this server doesn't have that".
 */
export async function jellyfinGet<T>(base: string, auth: JellyfinAuth, path: string, signal?: AbortSignal): Promise<T> {
  const call = jellyfinClient(base, auth, signal, serverFetch);
  const [p, qp] = splitPath(path);
  const positive = (k: string, d: number) => {
    const v = Number(qp.get(k));
    return Number.isFinite(v) && v > 0 ? v : d;
  };
  const limit = Math.min(positive('limit', 50), MAX_PAGE);
  const offset = Math.max(0, Number(qp.get('offset')) || 0);
  const q = qp.get('q')?.trim() ?? '';
  const key = `${base}|${auth.userId}`;
  const scope = async () => ({ userId: auth.userId, libraries: await musicLibraries(call, key, auth.userId) });
  let m: RegExpExecArray | null;
  const idOf = (raw: string) => {
    const id = decodeURIComponent(raw);
    if (!isJellyfinId(id)) throw new JellyfinError(msg('Not found'), 404);
    return id;
  };
  const one = async (id: string): Promise<JfItem> => {
    const found = items(await call<JfList>('GET', byIdsPath(auth.userId, [id])))[0];
    if (!found) throw new JellyfinError(msg('Not found'), 404);
    return found;
  };

  if (p === '/api/health') {
    const info = parsePublicInfo(await call('GET', '/System/Info/Public'));
    if (!info) throw new JellyfinError(NOT_JELLYFIN_MESSAGE, null, 'not-jellyfin');
    // A signed request: a revoked token answers 401 here, which the app shows as "sign in again".
    const libraries = await musicLibraries(call, key, auth.userId, true);
    const count = await call<JfList>('GET', `/Items${queryOf({ userId: auth.userId, parentId: libraries.length === 1 ? libraries[0] : undefined, includeItemTypes: 'Audio', recursive: true, limit: 0 })}`);
    return { ok: true, name: 'jellyfin', version: info.version, trackCount: count.TotalRecordCount ?? 0, authRequired: false } satisfies ApiHealth as T;
  }

  if (p === '/api/search') {
    const s = await scope();
    const [songs, albums, artists] = await Promise.all([
      call<JfList>('GET', songsPath(s, { q, limit, offset: 0 })),
      call<JfList>('GET', albumsPath(s, { q, limit: Math.min(limit, 20), offset: 0 })),
      call<JfList>('GET', artistsPath(s, { q, limit: Math.min(limit, 20), offset: 0 })),
    ]);
    return { tracks: items(songs).map(mapSong), albums: items(albums).map(mapAlbum), artists: items(artists).map(mapArtist) } satisfies ApiSearch as T;
  }

  if (p === '/api/tracks') {
    const r = await call<JfList>('GET', songsPath(await scope(), { q, sort: qp.get('sort') ?? undefined, limit, offset }));
    return page(r, items(r).map(mapSong), limit, offset) as T;
  }

  if (p === '/api/tracks/lookup') {
    const ids = jellyfinIds((qp.get('ids') ?? '').split(',').filter(Boolean));
    if (!ids.length) return { items: [] } as T;
    const r = await call<JfList>('GET', byIdsPath(auth.userId, ids));
    return { items: items(r).map(mapSong) } as T;
  }

  // Never prune on a Jellyfin server: a missing answer is not proof of a deletion.
  if (p === '/api/tracks/gone') return { gone: [] } as T;

  if ((m = /^\/api\/tracks\/([^/]+)\/lyrics$/.exec(p))) {
    const id = idOf(m[1]!);
    try {
      const l = mapLyrics(await call<JfLyrics>('GET', `/Audio/${id}/Lyrics`));
      if (l) return l as T;
    } catch (e) {
      // 404: no lyrics (or a server older than 10.9, which has no such call). Anything else is a real failure.
      if (!(e instanceof JellyfinError) || e.status !== 404) throw e;
    }
    return { synced: null, plain: null, instrumental: false, source: null } satisfies Lyrics as T;
  }

  if ((m = /^\/api\/tracks\/([^/]+)$/.exec(p))) return mapSong(await one(idOf(m[1]!))) as T;

  if (p === '/api/albums') {
    const r = await call<JfList>('GET', albumsPath(await scope(), { q, limit, offset }));
    return page(r, items(r).map(mapAlbum), limit, offset) as T;
  }

  if ((m = /^\/api\/albums\/([^/]+)$/.exec(p))) {
    const id = idOf(m[1]!);
    const [album, songs] = await Promise.all([one(id), call<JfList>('GET', albumSongsPath(auth.userId, id))]);
    return { ...mapAlbum(album), tracks: items(songs).map(mapSong) } as T;
  }

  if (p === '/api/artists') {
    const r = await call<JfList>('GET', artistsPath(await scope(), { q, limit, offset }));
    return page(r, items(r).map(mapArtist), limit, offset) as T;
  }

  if ((m = /^\/api\/artists\/([^/]+)$/.exec(p))) {
    const id = idOf(m[1]!);
    const s = await scope();
    const [artist, albums, songs] = await Promise.all([one(id), call<JfList>('GET', artistAlbumsPath(s, id)), call<JfList>('GET', artistSongsPath(s, id))]);
    const tracks = items(songs).map(mapSong);
    return { ...mapArtist(artist), trackCount: tracks.length, albums: items(albums).map(mapAlbum), tracks } as T;
  }

  // The server's own playlists (Blednify's playlists live on the phone; these are read-only here).
  if (p === '/api/server-playlists') {
    const r = await call<JfList>('GET', playlistsPath(auth.userId));
    // Playlists of video and photo libraries are not for this app.
    return { items: items(r).filter((i) => !i.MediaType || i.MediaType === 'Audio').map(mapPlaylist) } as T;
  }

  if ((m = /^\/api\/server-playlists\/([^/]+)$/.exec(p))) {
    const id = idOf(m[1]!);
    const [playlist, songs] = await Promise.all([one(id), call<JfList>('GET', playlistSongsPath(auth.userId, id))]);
    return mapPlaylistDetail(playlist, items(songs)) as T;
  }

  throw new JellyfinError(msg('This server is a Jellyfin server and has no such feature'), 404);
}

// --- Sign-in and checks ----------------------------------------------------------------------------

/** POST /Users/AuthenticateByName. Throws JellyfinError('Wrong username or password', 401) for a bad login. */
export async function jellyfinLogin(base: string, user: string, password: string, deviceId: string, signal?: AbortSignal, fetchImpl: typeof fetch = fetch): Promise<JellyfinAuth> {
  const call = jellyfinClient(base, { deviceId }, signal, fetchImpl);
  const r = await call<{ AccessToken?: string; User?: { Id?: string; Name?: string } }>('POST', '/Users/AuthenticateByName', { Username: user.trim(), Pw: password }, { login: true });
  if (!r?.AccessToken || !r.User?.Id) throw new JellyfinError(NOT_JELLYFIN_MESSAGE, null, 'not-jellyfin');
  return { user: r.User.Name || user.trim(), token: r.AccessToken, userId: r.User.Id, deviceId };
}

/**
 * Ends a sign-in on the server (POST /Sessions/Logout), so the token the app is leaving doesn't stay valid in the
 * server's Devices list. Best effort: the server being down or slow (3 s) must not hold up changing the connection.
 */
export async function jellyfinLogout(base: string, auth: JellyfinAuth, timeoutMs = 3_000, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    await jellyfinClient(base, auth, ctl.signal, fetchImpl)('POST', '/Sessions/Logout');
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export type JellyfinProbe = {
  /** The address is a Jellyfin server (its public info answered). */
  isJellyfin: boolean;
  version?: string;
  trackCount?: number;
  /** Set when the login worked and the account has a music library. */
  auth?: JellyfinAuth;
  error?: string;
  /** The account has no music library (a fixable setup problem, not a wrong address). */
  noMusic?: boolean;
};

/**
 * Checks an address, and a login when given, before they are saved. Network failures throw (the caller words them);
 * everything Jellyfin itself answers comes back as a result: not Jellyfin, wrong password, no music library.
 */
export async function probeJellyfin(
  base: string,
  login: { user: string; password: string; deviceId: string } | null,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<JellyfinProbe> {
  let info: { name: string; version: string } | null;
  try {
    info = parsePublicInfo(await jellyfinClient(base, { deviceId: login?.deviceId ?? '' }, signal, fetchImpl)('GET', '/System/Info/Public'));
  } catch (e) {
    if (e instanceof JellyfinError) return { isJellyfin: false, error: NOT_JELLYFIN_MESSAGE };
    throw e;
  }
  if (!info) return { isJellyfin: false, error: NOT_JELLYFIN_MESSAGE };
  if (!login) return { isJellyfin: true, version: info.version };
  let auth: JellyfinAuth;
  try {
    auth = await jellyfinLogin(base, login.user, login.password, login.deviceId, signal, fetchImpl);
  } catch (e) {
    if (e instanceof JellyfinError) return { isJellyfin: true, version: info.version, error: e.message };
    throw e;
  }
  const call = jellyfinClient(base, auth, signal, fetchImpl);
  try {
    const libraries = await musicLibraries(call, `${base}|${auth.userId}`, auth.userId, true);
    const count = await call<JfList>('GET', `/Items${queryOf({ userId: auth.userId, parentId: libraries.length === 1 ? libraries[0] : undefined, includeItemTypes: 'Audio', recursive: true, limit: 0 })}`);
    return { isJellyfin: true, version: info.version, trackCount: count.TotalRecordCount ?? 0, auth };
  } catch (e) {
    if (e instanceof JellyfinError) return { isJellyfin: true, version: info.version, error: e.message, noMusic: e.code === 'no-music' };
    throw e;
  }
}

// --- Writes (used by jellyfin-sync.ts) -------------------------------------------------------------

const send = (call: JellyfinCall, method: 'POST' | 'DELETE', path: string, legacy: string, body?: unknown) =>
  call(method, path, body).catch((e: unknown) => {
    // Servers before 10.9 only have the per-user routes.
    if (e instanceof JellyfinError && (e.status === 404 || e.status === 405)) return call(method, legacy, body);
    throw e;
  });

/** Favourite (or un-favourite) one song. */
export const setFavourite = (call: JellyfinCall, userId: string, id: string, on: boolean): Promise<unknown> =>
  send(call, on ? 'POST' : 'DELETE', `/UserFavoriteItems/${id}${queryOf({ userId })}`, `/Users/${userId}/FavoriteItems/${id}`);

/** Marks a song played at `date` (ISO), for plays that were queued while the server couldn't be reached. */
export const markPlayed = (call: JellyfinCall, userId: string, id: string, date: string): Promise<unknown> =>
  send(call, 'POST', `/UserPlayedItems/${id}${queryOf({ userId, datePlayed: date })}`, `/Users/${userId}/PlayedItems/${id}${queryOf({ datePlayed: date })}`);
