import { serverFetch } from './server-route';
/**
 * Subsonic / OpenSubsonic servers (Navidrome, Gonic, Airsonic-Advanced, Ampache, LMS, ...).
 *
 * The app talks to a server through Blednify's own read API (docs/API.md). For a Subsonic server, `apiGet`
 * hands the same Blednify paths to `subsonicGet`, which answers them from the Subsonic API and returns the
 * same JSON shapes, so every screen, the player, downloads and Android Auto work unchanged. Stream and cover
 * URLs carry the token auth in the query, which the Subsonic API defines, so media elements need no headers.
 *
 * One path exists only here: /api/server-playlists (and /:id) lists the server's own playlists, which the app shows
 * read-only next to the phone's (core/server-playlists.ts). A Blednify server has none, so the app never asks it.
 *
 * Not available on a Subsonic server: Admin mode (uploads, deletes, rescans, artist merges), playlist imports and
 * the encrypted library backup, which are Blednify-server features.
 */
import type { ApiAlbum, ApiArtist, ApiHealth, ApiPage, ApiSearch, ApiServerPlaylist, ApiServerPlaylistDetail, ApiTrack } from './api';
import type { Lyrics } from './lyrics';
import { linesFromTimed, stripWordTags } from './lyrics-pure';
import { isJellyfinId } from './jellyfin-pure';
import { md5 } from './md5';
import type { SubsonicAuth } from './settings';
import { msg, t } from '@/i18n';

const API_VERSION = '1.16.1';
const CLIENT = 'Blednify';
const MAX_ALBUM_PAGE = 500;
/** Albums read at once when an artist page or "newest songs" needs their tracks. */
const ALBUM_FANOUT = 6;

// --- Auth and URLs -----------------------------------------------------------------------------

/** Token auth for a password: `t = md5(password + salt)`. Keep the salt with it so media URLs stay stable (caches). */
export function subsonicAuthWithSalt(user: string, password: string, salt: string): SubsonicAuth {
  return { user: user.trim(), t: md5(password + salt), s: salt };
}

export function authQuery(auth: SubsonicAuth): string {
  return `u=${encodeURIComponent(auth.user)}&t=${auth.t}&s=${auth.s}&v=${API_VERSION}&c=${CLIENT}`;
}

/**
 * Cover ids by song id, learned from every song this module maps. Navidrome also accepts a bare song id, so a
 * song restored from storage before any list loaded still gets its cover there.
 */
const coverBySong = new Map<string, string>();

/**
 * `kbps` caps the bitrate (`maxBitRate`, the server transcodes above it); null/absent = the file as it is. A converted
 * download (`forDownload`) names MP3: the server's default (Opus on a stock Navidrome, ADTS AAC elsewhere) comes out
 * above the asked rate or with a wrong duration, MP3 keeps the rate and is a file a player can seek.
 */
export const subsonicStreamUrl = (base: string, auth: SubsonicAuth, id: string, kbps?: number | null, forDownload = false) =>
  `${base}/rest/stream.view?id=${encodeURIComponent(id)}&${authQuery(auth)}${kbps ? `&maxBitRate=${kbps}${forDownload ? '&format=mp3' : ''}` : ''}`;

export const subsonicCoverUrl = (base: string, auth: SubsonicAuth, id: string) =>
  `${base}/rest/getCoverArt.view?id=${encodeURIComponent(coverBySong.get(id) ?? id)}&${authQuery(auth)}`;

/**
 * Whether `id` can be a song of a Subsonic server. After a switch the app still holds songs of the server it had before:
 * Jellyfin's ids are 32 hex digits and Blednify's 16, shapes Navidrome (22 characters) and the others never produce, so
 * those are dropped before they cost a request, a star or a play report on a server that doesn't have them.
 */
const wrongShape = (id: string): boolean => isJellyfinId(id) || /^[0-9a-f]{16}$/i.test(id);
/**
 * That shape test is a guess about other servers' ids: a Subsonic server that really uses 32 (or 16) hex digits would lose
 * its stars, lookups and covers to it. So the server's own answers overrule it: when most of a page of songs it sent have
 * the "wrong" shape, the server's ids are that shape and the test is off for it (core/id-shapes.ts keeps the verdict per
 * server, wired at startup; without it the test is always on).
 */
let shapeTrusted: () => boolean = () => true;
let shapeLearn: ((ids: readonly string[]) => void) | null = null;
export function wireIdShapes(w: { trusted(): boolean; learn(ids: readonly string[]): void }): void {
  shapeTrusted = w.trusted;
  shapeLearn = w.learn;
}
/** More than half of a page of the server's own song ids have the shape the test calls foreign (three songs or more). */
export const mostlyForeignShaped = (ids: readonly string[]): boolean => ids.length >= 3 && ids.filter(wrongShape).length * 2 > ids.length;
/** Songs the server sent: lets the shape test learn from them. */
const seen = <T extends { id: string }>(items: T[]): T[] => {
  shapeLearn?.(items.map((t) => t.id));
  return items;
};

export const isSubsonicId = (id: string): boolean => !wrongShape(id) || !shapeTrusted();
export const subsonicIds = (ids: readonly string[]): string[] => ids.filter(isSubsonicId);

export const isSubsonicCoverUrl = (uri: string) => /\/rest\/getCoverArt(\.view)?\?/.test(uri);

// --- Wire types (the fields we read) -----------------------------------------------------------

export type SubSong = {
  id: string;
  title?: string;
  album?: string;
  artist?: string;
  displayArtist?: string;
  albumId?: string;
  parent?: string;
  artistId?: string;
  track?: number;
  discNumber?: number;
  year?: number;
  genre?: string;
  coverArt?: string;
  size?: number;
  contentType?: string;
  suffix?: string;
  duration?: number;
  bitRate?: number;
  samplingRate?: number;
  bitDepth?: number;
  created?: string;
  isDir?: boolean;
  starred?: string;
  /** OpenSubsonic: ReplayGain in dB, peaks linear. */
  replayGain?: { trackGain?: number; albumGain?: number; trackPeak?: number; albumPeak?: number };
};
type SubAlbum = {
  id: string;
  name?: string;
  title?: string;
  album?: string;
  artist?: string;
  displayArtist?: string;
  artistId?: string;
  coverArt?: string;
  songCount?: number;
  duration?: number;
  year?: number;
  song?: SubSong[];
};
type SubArtist = { id: string; name: string; coverArt?: string; albumCount?: number; album?: SubAlbum[] };
export type SubPlaylist = {
  id: string;
  name?: string;
  comment?: string;
  owner?: string;
  public?: boolean;
  songCount?: number;
  duration?: number;
  created?: string;
  changed?: string;
  coverArt?: string;
  entry?: SubSong[];
};
type StructuredLyrics = { synced?: boolean; offset?: number; line?: { start?: number; value?: string }[] };
type SubResponse = {
  status: 'ok' | 'failed';
  error?: { code: number; message?: string };
  type?: string;
  serverVersion?: string;
  version?: string;
  openSubsonic?: boolean;
  openSubsonicExtensions?: { name?: string; versions?: number[] }[];
  scanStatus?: { count?: number };
  searchResult3?: { artist?: SubArtist[]; album?: SubAlbum[]; song?: SubSong[] };
  albumList2?: { album?: SubAlbum[] };
  album?: SubAlbum;
  artist?: SubArtist;
  artists?: { index?: { artist?: SubArtist[] }[] };
  song?: SubSong;
  lyricsList?: { structuredLyrics?: StructuredLyrics[] };
  lyrics?: { value?: string };
  starred2?: { song?: SubSong[] };
  playlists?: { playlist?: SubPlaylist[] };
  playlist?: SubPlaylist;
};

// --- Mapping to Blednify's shapes --------------------------------------------------------------

const LOSSLESS = /^(flac|alac|wav|wave|aif|aiff|ape|wv|dsf|dff)$/i;

export function mapSong(s: SubSong): ApiTrack {
  if (s.coverArt) coverBySong.set(s.id, s.coverArt);
  const suffix = s.suffix ?? null;
  return {
    id: s.id,
    title: s.title || 'Unknown title',
    artist: s.displayArtist || s.artist || 'Unknown Artist',
    album: s.album || 'Unknown Album',
    albumId: s.albumId ?? s.parent ?? '',
    artistId: s.artistId ?? '',
    durationMs: Math.round((s.duration ?? 0) * 1000),
    trackNumber: s.track ?? null,
    discNumber: s.discNumber ?? null,
    year: s.year || null,
    genre: s.genre || null,
    mimeType: s.contentType || 'audio/mpeg',
    sizeBytes: s.size ?? 0,
    bitrate: s.bitRate ?? null,
    hasArtwork: !!s.coverArt,
    addedAt: s.created ?? '',
    edited: false,
    codec: suffix ? suffix.toUpperCase() : null,
    sampleRate: s.samplingRate ?? null,
    bitDepth: s.bitDepth || null,
    lossless: !!suffix && LOSSLESS.test(suffix),
    ...replayGainOf(s.replayGain),
  };
}

const num = (n: unknown): number | null => (typeof n === 'number' && Number.isFinite(n) ? n : null);

/** OpenSubsonic `replayGain` → the track fields; a server without it (or a song without tags) says "none". */
export function replayGainOf(r: SubSong['replayGain']): Pick<ApiTrack, 'rgTrackGain' | 'rgTrackPeak' | 'rgAlbumGain' | 'rgAlbumPeak'> {
  return { rgTrackGain: num(r?.trackGain), rgTrackPeak: num(r?.trackPeak), rgAlbumGain: num(r?.albumGain), rgAlbumPeak: num(r?.albumPeak) };
}

export function mapAlbum(a: SubAlbum): ApiAlbum {
  return {
    id: a.id,
    title: a.name || a.title || a.album || 'Unknown Album',
    artist: a.displayArtist || a.artist || 'Unknown Artist',
    artistId: a.artistId ?? '',
    year: a.year || null,
    trackCount: a.songCount ?? a.song?.length ?? 0,
    durationMs: Math.round((a.duration ?? 0) * 1000),
    // The app builds cover URLs from this id; a Subsonic cover id goes straight to getCoverArt.
    artworkTrackId: a.coverArt ?? null,
  };
}

export function mapArtist(a: SubArtist, trackCount = 0): ApiArtist {
  return {
    id: a.id,
    name: a.name,
    albumCount: a.albumCount ?? a.album?.length ?? 0,
    trackCount,
    artworkTrackId: a.coverArt ?? null,
  };
}

/** A server playlist (getPlaylists / getPlaylist), without its songs. */
export function mapPlaylist(p: SubPlaylist): ApiServerPlaylist {
  return {
    id: p.id,
    name: p.name?.trim() || 'Untitled playlist',
    owner: p.owner || null,
    comment: p.comment?.trim() || null,
    public: !!p.public,
    trackCount: p.songCount ?? p.entry?.length ?? 0,
    durationMs: Math.round((p.duration ?? 0) * 1000),
    artworkTrackId: p.coverArt ?? null,
    updatedAt: p.changed ?? p.created ?? '',
  };
}

/** A server playlist with its songs, in the server's order (a song may appear more than once). */
export function mapPlaylistDetail(p: SubPlaylist): ApiServerPlaylistDetail {
  const tracks = list(p.entry)
    .filter((s) => !s.isDir)
    .map(mapSong);
  return { ...mapPlaylist(p), trackCount: p.songCount ?? tracks.length, tracks };
}

export function mapLyrics(r: SubResponse): Lyrics | null {
  const list = r.lyricsList?.structuredLyrics ?? [];
  const pick = list.find((l) => l.synced && l.line?.length) ?? list.find((l) => l.line?.length);
  if (pick?.line?.length) {
    const offset = pick.offset ?? 0;
    if (pick.synced) {
      const synced = linesFromTimed(pick.line.map((l) => ({ timeMs: l.start ?? 0, text: l.value ?? '' })), offset);
      // The plain text keeps the server's order.
      const given = pick.line.map((l) => stripWordTags(l.value ?? '').trim()).join('\n').trim();
      return { synced, plain: given || null, instrumental: false, source: 'embedded' };
    }
    const plain = pick.line.map((l) => l.value ?? '').join('\n').trim() || null;
    return { synced: null, plain, instrumental: false, source: 'embedded' };
  }
  const text = r.lyrics?.value?.trim();
  return text ? { synced: null, plain: text, instrumental: false, source: 'embedded' } : null;
}

// --- Transport ---------------------------------------------------------------------------------

export class SubsonicError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly code: number | null = null,
  ) {
    super(message);
    this.name = 'SubsonicError';
  }
}

/** Plain-language message for a Subsonic error code. */
function codeMessage(code: number, fallback?: string): string {
  if (code === 40 || code === 41) return msg('Wrong username or password');
  if (code === 44) return msg('Not an API key this server knows');
  if (code === 50) return msg('This account may not do that');
  if (code === 70) return msg('Not found');
  if (code === 20 || code === 30) return msg('The server and the app disagree on the Subsonic version');
  return fallback || t('Subsonic error {code}', { code });
}

export type SubsonicFetch = (method: string, params?: Record<string, string | number | undefined>) => Promise<SubResponse>;

/** A Subsonic API caller for one server; `fetchImpl` and the signal come from the caller (apiGet's timeout). */
export function subsonicClient(base: string, auth: SubsonicAuth, signal?: AbortSignal, fetchImpl: typeof fetch = fetch): SubsonicFetch {
  return async (method, params = {}) => {
    let q = `${authQuery(auth)}&f=json`;
    for (const [k, v] of Object.entries(params)) if (v !== undefined) q += `&${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`;
    const res = await fetchImpl(`${base}/rest/${method}.view?${q}`, { signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new SubsonicError(res.status === 404 ? msg('Not a Subsonic server') : `HTTP ${res.status}`, res.status);
    let body: { 'subsonic-response'?: SubResponse };
    try {
      body = (await res.json()) as { 'subsonic-response'?: SubResponse };
    } catch {
      throw new SubsonicError(msg("That address didn't answer like a Subsonic server"), null);
    }
    const r = body['subsonic-response'];
    if (!r) throw new SubsonicError(msg("That address didn't answer like a Subsonic server"), null);
    if (r.status !== 'ok') {
      const code = r.error?.code ?? 0;
      throw new SubsonicError(codeMessage(code, r.error?.message), code === 70 ? 404 : code === 40 || code === 41 ? 401 : null, code);
    }
    return r;
  };
}

// --- Blednify paths answered from Subsonic -----------------------------------------------------

export const list = <T>(v: T[] | T | undefined): T[] => (Array.isArray(v) ? v : v ? [v] : []);

async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]!);
      }
    }),
  );
  return out;
}

/** Scan count, cached between calls: lists without a total use it to know when to stop paging. */
let knownCount: { key: string; count: number } | null = null;

async function health(call: SubsonicFetch, key: string): Promise<ApiHealth> {
  try {
    const r = await call('getScanStatus');
    const count = r.scanStatus?.count;
    if (typeof count === 'number') knownCount = { key, count };
    return { ok: true, name: 'subsonic', version: r.serverVersion ?? r.version ?? '', trackCount: count, authRequired: false };
  } catch (e) {
    // getScanStatus is optional (and admin-only on some servers); ping is not.
    if (e instanceof SubsonicError && e.code === 40) throw e;
    const r = await call('ping');
    return { ok: true, name: 'subsonic', version: r.serverVersion ?? r.version ?? '', authRequired: false };
  }
}

async function albumSongs(call: SubsonicFetch, id: string): Promise<{ album: SubAlbum; songs: SubSong[] }> {
  const r = await call('getAlbum', { id });
  const album = r.album ?? { id };
  return { album, songs: list(album.song) };
}

/** Songs of the newest albums, newest album first, until `need` songs are known. */
async function newestSongs(call: SubsonicFetch, need: number): Promise<SubSong[]> {
  const out: SubSong[] = [];
  for (let offset = 0; out.length < need; offset += ALBUM_FANOUT * 2) {
    const r = await call('getAlbumList2', { type: 'newest', size: ALBUM_FANOUT * 2, offset });
    const albums = list(r.albumList2?.album);
    if (!albums.length) break;
    const songs = await mapLimit(albums, ALBUM_FANOUT, async (a) => (await albumSongs(call, a.id)).songs);
    for (const s of songs) out.push(...s);
  }
  return out;
}

/** A page whose total is only known as "at least one more" while pages come back full. */
function openPage<T>(items: T[], limit: number, offset: number, known?: number): ApiPage<T> {
  const total = known ?? offset + items.length + (items.length >= limit ? 1 : 0);
  return { items, total: Math.max(total, offset + items.length), limit, offset };
}

async function allArtists(call: SubsonicFetch): Promise<SubArtist[]> {
  const r = await call('getArtists');
  return list(r.artists?.index).flatMap((i) => list(i.artist));
}

/** Path and query of a relative URL. Hermes' URL has no searchParams, so this is done by hand. */
export function splitPath(path: string): [string, Map<string, string>] {
  const at = path.indexOf('?');
  const params = new Map<string, string>();
  if (at >= 0) {
    for (const part of path.slice(at + 1).split('&')) {
      if (!part) continue;
      const eq = part.indexOf('=');
      const k = decodeURIComponent((eq < 0 ? part : part.slice(0, eq)).replace(/\+/g, ' '));
      params.set(k, eq < 0 ? '' : decodeURIComponent(part.slice(eq + 1).replace(/\+/g, ' ')));
    }
  }
  return [at >= 0 ? path.slice(0, at) : path, params];
}

/**
 * Answers a Blednify GET path (`/api/...`) from a Subsonic server. Unknown or write-only paths fail with 404, which
 * the app already treats as "this server doesn't have that".
 */
export async function subsonicGet<T>(base: string, auth: SubsonicAuth, path: string, signal?: AbortSignal): Promise<T> {
  const call = subsonicClient(base, auth, signal, serverFetch);
  const [p, qp] = splitPath(path);
  const num = (k: string, d: number) => {
    const v = Number(qp.get(k));
    return Number.isFinite(v) && v > 0 ? v : d;
  };
  const limit = num('limit', 50);
  const offset = Math.max(0, Number(qp.get('offset')) || 0);
  const key = `${base}|${auth.user}`;
  let m: RegExpExecArray | null;

  if (p === '/api/health') return (await health(call, key)) as T;

  if (p === '/api/search') {
    const r = await call('search3', { query: qp.get('q') ?? '', songCount: limit, albumCount: Math.min(limit, 20), artistCount: Math.min(limit, 20) });
    const res = r.searchResult3 ?? {};
    const out: ApiSearch = {
      tracks: list(res.song).filter((s) => !s.isDir).map(mapSong),
      albums: list(res.album).map(mapAlbum),
      artists: list(res.artist).map((a) => mapArtist(a)),
    };
    return out as T;
  }

  if (p === '/api/tracks') {
    const q = qp.get('q')?.trim() ?? '';
    if (!q && qp.get('sort') === 'added') {
      const songs = await newestSongs(call, offset + limit);
      return openPage(seen(songs.slice(offset, offset + limit).map(mapSong)), limit, offset, songs.length < offset + limit ? songs.length : undefined) as T;
    }
    const r = await call('search3', { query: q, songCount: limit, songOffset: offset, albumCount: 0, artistCount: 0 });
    const items = seen(list(r.searchResult3?.song).filter((s) => !s.isDir).map(mapSong));
    const known = !q && knownCount?.key === key ? knownCount.count : undefined;
    return openPage(items, limit, offset, items.length < limit ? offset + items.length : known) as T;
  }

  if (p === '/api/tracks/lookup') {
    const ids = subsonicIds((qp.get('ids') ?? '').split(',').filter(Boolean));
    const found = await mapLimit(ids, ALBUM_FANOUT, async (id) => {
      try {
        const r = await call('getSong', { id });
        return r.song ? mapSong(r.song) : null;
      } catch {
        return null;
      }
    });
    return { items: found.filter((t): t is ApiTrack => !!t) } as T;
  }

  // Never prune on a Subsonic server: it has no record of deletions, and a missing answer is not proof.
  if (p === '/api/tracks/gone') return { gone: [] } as T;

  if ((m = /^\/api\/tracks\/([^/]+)\/lyrics$/.exec(p))) {
    const id = decodeURIComponent(m[1]!);
    try {
      const r = await call('getLyricsBySongId', { id });
      const l = mapLyrics(r);
      if (l) return l as T;
    } catch {
      // Not an OpenSubsonic server, or no lyrics extension: try the classic call.
    }
    try {
      const song = (await call('getSong', { id })).song;
      if (song?.artist && song.title) {
        const l = mapLyrics(await call('getLyrics', { artist: song.artist, title: song.title }));
        if (l) return l as T;
      }
    } catch {
      // No lyrics on the server.
    }
    return { synced: null, plain: null, instrumental: false, source: null } satisfies Lyrics as T;
  }

  if ((m = /^\/api\/tracks\/([^/]+)$/.exec(p))) {
    const id = decodeURIComponent(m[1]!);
    if (!isSubsonicId(id)) throw new SubsonicError(msg('Not found'), 404); // a song of the server used before
    const r = await call('getSong', { id });
    if (!r.song) throw new SubsonicError(msg('Not found'), 404);
    return mapSong(r.song) as T;
  }

  if (p === '/api/albums') {
    const size = Math.min(limit, MAX_ALBUM_PAGE);
    const r = await call('getAlbumList2', { type: 'alphabeticalByName', size, offset });
    const items = list(r.albumList2?.album).map(mapAlbum);
    return openPage(items, size, offset, items.length < size ? offset + items.length : undefined) as T;
  }

  if ((m = /^\/api\/albums\/([^/]+)$/.exec(p))) {
    const { album, songs } = await albumSongs(call, decodeURIComponent(m[1]!));
    return { ...mapAlbum(album), tracks: seen(songs.map(mapSong)) } as T;
  }

  if (p === '/api/artists') {
    const q = qp.get('q')?.trim().toLowerCase() ?? '';
    const all = (await allArtists(call)).filter((a) => !q || a.name.toLowerCase().includes(q));
    const items = all.slice(offset, offset + limit).map((a) => mapArtist(a));
    return { items, total: all.length, limit, offset } satisfies ApiPage<ApiArtist> as T;
  }

  if ((m = /^\/api\/artists\/([^/]+)$/.exec(p))) {
    const r = await call('getArtist', { id: decodeURIComponent(m[1]!) });
    if (!r.artist) throw new SubsonicError(msg('Not found'), 404);
    const albums = list(r.artist.album);
    const perAlbum = await mapLimit(albums, ALBUM_FANOUT, (a) => albumSongs(call, a.id).then((x) => x.songs).catch(() => []));
    const tracks = perAlbum.flat().map(mapSong);
    return { ...mapArtist(r.artist, tracks.length), albums: albums.map(mapAlbum), tracks } as T;
  }

  // The server's own playlists (Blednify's playlists live on the phone; these are read-only here).
  if (p === '/api/server-playlists') {
    const r = await call('getPlaylists');
    return { items: list(r.playlists?.playlist).map(mapPlaylist) } as T;
  }

  if ((m = /^\/api\/server-playlists\/([^/]+)$/.exec(p))) {
    const r = await call('getPlaylist', { id: decodeURIComponent(m[1]!) });
    if (!r.playlist) throw new SubsonicError(msg('Not found'), 404);
    return mapPlaylistDetail(r.playlist) as T;
  }

  throw new SubsonicError(msg('This server is a Subsonic server and has no such feature'), 404);
}

/** Checks an address and login before they are saved. */
export async function probeSubsonic(base: string, auth: SubsonicAuth | null, signal?: AbortSignal): Promise<{ isSubsonic: boolean; trackCount?: number; type?: string; error?: string }> {
  const call = subsonicClient(base, auth ?? { user: '', t: '', s: '' }, signal);
  try {
    const r = await call('ping');
    if (!auth) return { isSubsonic: true };
    let trackCount: number | undefined;
    try {
      trackCount = (await call('getScanStatus')).scanStatus?.count;
    } catch {
      // Optional.
    }
    return { isSubsonic: true, trackCount, type: r.type };
  } catch (e) {
    if (e instanceof SubsonicError && e.code !== null) return { isSubsonic: true, error: auth ? e.message : undefined };
    return { isSubsonic: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * The OpenSubsonic extensions a server lists (`getOpenSubsonicExtensions`, e.g. "transcodeOffset", "songLyrics"). An answer
 * that says the server doesn't have the call (not found, unknown method, an old Subsonic server) is a definite empty list;
 * a failure that says nothing about the server (offline, a 5xx, a refused login) is null: ask again another time.
 */
export async function subsonicExtensions(base: string, auth: SubsonicAuth, signal?: AbortSignal): Promise<string[] | null> {
  try {
    const r = await subsonicClient(base, auth, signal, serverFetch)('getOpenSubsonicExtensions');
    return list(r.openSubsonicExtensions).flatMap((e) => (typeof e?.name === 'string' ? [e.name] : []));
  } catch (e) {
    const answered = e instanceof SubsonicError && (e.status === 404 || (e.code !== null && e.code !== 40 && e.code !== 41));
    return answered ? [] : null;
  }
}
