/**
 * Android Auto.
 *
 * expo-audio's playback service is patched into a Media3 MediaLibraryService (patches/expo-audio@*.patch,
 * service/AutoLibrary.kt). The car shows up to four tabs, which we publish here as the top of the tree:
 *
 *   Home      Jump back in (recent albums, as tiles) · Recently played · New on server
 *   Library   Liked songs · Playlists (the phone's, then a Subsonic server's own) · Downloads
 *   Albums    every album, as tiles (listed when opened)
 *   Artists   every artist (listed when opened)
 *
 * Folders marked `lazy` are listed when the car opens them: native sends a `browse` request and we answer with
 * `setAutoChildren`. Searches from the car's keyboard or voice are lazy folders too (`?<query>`). Covers are
 * http(s) or file URIs here; native serves them to the car as content:// URIs (AutoArtProvider).
 *
 * Timers don't run while the app has no activity, so whatever must happen in the car is driven by native
 * requests: `refresh` when a car connects, `browse` for lazy folders, `play` / `search` / `resume`.
 *
 * When the driver picks something, native sends a `play` request and we build the queue exactly like a tap in
 * the app would.
 *
 * The heart next to previous / next (notification, lock screen and the car's now-playing screen) is drawn by native
 * from the state we hand it with `setLikeState`; a tap flips the icon at once and sends a `like` request. This module is imported by the app entry (index.ts) so that it also runs when the car starts
 * the app headless, before any screen exists.
 */
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

import {
  apiGet,
  queryString,
  sizedArtworkUrl,
  trackArtworkUrl,
  type ApiAlbum,
  type ApiArtist,
  type ApiPage,
  type ApiSearch,
  type ApiServerPlaylist,
  type ApiTrack,
} from './api';
import {
  fetchLikes,
  fetchLocalAlbumTracks,
  fetchLocalArtistTracks,
  fetchLocalLibrary,
  fetchPlaylist,
  fetchPlaylists,
  fetchRecents,
  searchLocal,
  toggleLike,
} from './library';
import { libIndex } from './lib-index';
import { loadMixes } from './mixes';
import { player } from './player/engine';
import { playerStore } from './player/store';
import { libKeys, onInvalidate } from './query-client';
import { fetchServerPlaylist, fetchServerPlaylists } from './server-playlists';
import { getServerBase, getSubsonic, settingsStore } from './settings';
import { startCore, whenCoreReady } from './startup';
import { albumsFromTracks, artistsFromTracks, dedupeByKey, fromApiAlbum, fromApiArtist, fromApiTrack, resolveTrack } from './tracks';
import type { AlbumView, AppTrack, ArtistView, Origin } from './types';
import { errorMessage } from './util';

type AutoRequest = { type: 'play' | 'search' | 'resume' | 'browse' | 'refresh' | 'like'; value: string };

type AutoNative = {
  setAutoLibrary(json: string): void;
  setAutoChildren(json: string): void;
  takeAutoRequests(): AutoRequest[];
  setLikeState(key: string | null, liked: boolean): void;
  addListener(event: 'onAutoRequest', listener: (r: AutoRequest) => void): { remove(): void };
};

/**
 * One browse node; `kids` or `lazy` makes it a folder. Mirrors AutoLibrary.walk on the native side.
 * `style` is how the folder shows its sub-folders (tiles or rows); songs are always rows.
 */
export type AutoNode = {
  id: string;
  title: string;
  sub?: string;
  play?: boolean;
  kids?: AutoNode[];
  lazy?: boolean;
  art?: string;
  style?: 'grid' | 'list';
  group?: string;
  kind?: 'album' | 'artist' | 'playlist';
};

const native = Platform.OS === 'android' ? requireOptionalNativeModule<AutoNative>('ExpoAudio') : null;

/** Tracks per list in the car. Driving UIs cap long lists anyway; this keeps the snapshot small. */
const LIST_CAP = 300;
const RECENT_LIMIT = 50;
const RECENT_SHOWN = 20;
const JUMP_BACK_ALBUMS = 8;
const NEW_LIMIT = 50;
const ALBUM_LIMIT = 500;
const ARTIST_LIMIT = 500;
const SEARCH_LIMIT = 30;
/** Covers for the car's tiles; the server and Subsonic both scale to this. */
const ART_PX = 256;
const PUBLISH_DEBOUNCE_MS = 2_000;
/** Recents change with every song played; the car's Recent folder can lag a little behind. */
const RECENTS_DEBOUNCE_MS = 60_000;
/** First publish waits until the app has settled after a cold start. */
const FIRST_PUBLISH_DELAY_MS = 5_000;
/** A list the car showed is played from the same copy for this long, so the order matches what was shown. */
const LIST_CACHE_MS = 10 * 60_000;
/** The server's playlist list is asked for at most this often while publishing (every library change publishes). */
const SERVER_PLAYLISTS_MS = 5 * 60_000;
/** After the server didn't answer, publish without its playlists for this long instead of waiting on it each time. */
const SERVER_PLAYLISTS_FAIL_MS = 60_000;
const SERVER_PLAYLISTS_TIMEOUT_MS = 6_000;
const SHUFFLE = '*shuffle';
const SEP = '|';

export const LISTS = {
  recent: 'recent',
  liked: 'liked',
  offline: 'offline',
  newest: 'new',
  albums: 'albums',
  artists: 'artists',
  playlists: 'playlists',
} as const;
const TABS = { home: 'tab:home', library: 'tab:library', albums: 'tab:albums', artists: 'tab:artists' } as const;
const playlistList = (id: string) => `pl:${id}`;
const mixList = (id: string) => `mix:${id}`;
/** A playlist kept on a Subsonic server; listed when opened (lazy). */
const serverPlaylistList = (id: string) => `spl:${id}`;
const SERVER_PLAYLIST_GROUP = 'On your server';
const albumList = (origin: Origin, id: string) => `album:${origin}:${id}`;
const artistList = (origin: Origin, id: string) => `artist:${origin}:${id}`;

/** `album:<origin>:<id>` / `artist:<origin>:<id>` → its parts (ids may contain colons). */
export function parseEntityList(list: string): { kind: 'album' | 'artist'; origin: Origin; id: string } | null {
  const m = /^(album|artist):(remote|local):(.+)$/.exec(list);
  return m ? { kind: m[1] as 'album' | 'artist', origin: m[2] as Origin, id: m[3]! } : null;
}

/** A play id is `<list>|<track key>`; the list part may itself contain `|` (a search), keys never do. */
export function splitPlayId(value: string): { list: string; key: string } | null {
  const at = value.lastIndexOf(SEP);
  return at > 0 ? { list: value.slice(0, at), key: value.slice(at + 1) } : null;
}

const art = (uri: string | null | undefined): string | undefined => (uri ? sizedArtworkUrl(uri, ART_PX) : undefined);

const coverOf = (tracks: readonly AppTrack[]) => art(tracks.map((t) => resolveTrack(t)).find((t) => t.artworkUri)?.artworkUri);

// --- Nodes -------------------------------------------------------------------------------------

export function trackNodes(list: string, tracks: readonly AppTrack[], shuffle: boolean, group?: string): AutoNode[] {
  // Resolved: downloads point at their saved cover, server songs at the current server.
  const unique = dedupeByKey(tracks).slice(0, LIST_CAP).map((t) => resolveTrack(t));
  const nodes: AutoNode[] = unique.map((t) => ({ id: `${list}${SEP}${t.key}`, title: t.title, sub: t.artist, art: art(t.artworkUri), group }));
  if (shuffle && unique.length > 1) nodes.unshift({ id: `${list}${SEP}${SHUFFLE}`, title: 'Shuffle all', play: true, art: nodes[0]?.art, group });
  return nodes;
}

export function albumNode(a: AlbumView, group?: string): AutoNode {
  return { id: albumList(a.origin, a.id), title: a.title, sub: a.artist, art: art(a.artworkUri), lazy: true, kind: 'album', group };
}

function artistNode(a: ArtistView): AutoNode {
  return { id: artistList(a.origin, a.id), title: a.name, art: art(a.artworkUri), lazy: true, kind: 'artist' };
}

/** Albums of the recently played songs, most recent first. */
export function recentAlbums(recents: readonly AppTrack[], limit: number): AlbumView[] {
  const seen = new Set<string>();
  const out: AlbumView[] = [];
  for (const t of recents) {
    const key = `${t.origin}:${t.albumId}`;
    if (!t.albumId || seen.has(key)) continue;
    seen.add(key);
    out.push({ id: t.albumId, origin: t.origin, title: t.album, artist: t.artist, artistId: t.artistId, year: t.year, trackCount: 0, durationMs: 0, artworkUri: t.artworkUri });
    if (out.length >= limit) break;
  }
  return out;
}

/** A server playlist as a lazy folder: its songs are only asked for when the car opens it. */
export function serverPlaylistNode(p: ApiServerPlaylist, base: string): AutoNode {
  return {
    id: serverPlaylistList(p.id),
    title: p.name,
    sub: p.trackCount === 1 ? '1 song' : `${p.trackCount} songs`,
    art: p.artworkTrackId ? art(trackArtworkUrl(base, p.artworkTrackId)) : undefined,
    lazy: true,
    kind: 'playlist',
    group: SERVER_PLAYLIST_GROUP,
  };
}

let serverPlaylistsCache: { key: string; at: number; ok: boolean; items: ApiServerPlaylist[] } | null = null;
let serverPlaylistsLoading: string | null = null;

const serverPlaylistsKey = (): { key: string; base: string } | null => {
  const base = getServerBase();
  const user = getSubsonic()?.user;
  return base && user ? { key: `${base}|${user}`, base } : null;
};

/**
 * The Subsonic server's playlists for the tree, as last fetched; none on a Blednify server or while the server
 * doesn't answer. Never waits on the network: a car often has no signal, and JS timers (so apiGet's timeout) don't
 * run while the car woke the app, so a hanging request would hold the whole tree back. A stale list is refreshed in
 * the background and the tree published again when it changed.
 */
function serverPlaylists(): { base: string; items: ApiServerPlaylist[] } {
  const k = serverPlaylistsKey();
  if (!k) return { base: '', items: [] };
  const hit = serverPlaylistsCache?.key === k.key ? serverPlaylistsCache : null;
  if (!hit || Date.now() - hit.at >= (hit.ok ? SERVER_PLAYLISTS_MS : SERVER_PLAYLISTS_FAIL_MS)) void refreshServerPlaylists(k.key, k.base);
  return { base: k.base, items: hit?.items ?? [] };
}

async function refreshServerPlaylists(key: string, base: string) {
  if (serverPlaylistsLoading === key) return;
  serverPlaylistsLoading = key;
  let items: ApiServerPlaylist[] = [];
  let ok = false;
  try {
    items = await fetchServerPlaylists(base, undefined, SERVER_PLAYLISTS_TIMEOUT_MS);
    ok = true;
  } catch {
    // Offline (usual in a car): no server group; the phone's playlists and downloads still play.
  } finally {
    serverPlaylistsLoading = null;
  }
  if (serverPlaylistsKey()?.key !== key) return;
  const before = serverPlaylistsCache?.key === key ? serverPlaylistsCache.items : [];
  serverPlaylistsCache = { key, at: Date.now(), ok, items };
  // Straight to publish, not through a timer (see above).
  if (JSON.stringify(items) !== JSON.stringify(before)) void publish();
}

async function buildTree(): Promise<AutoNode[]> {
  const [recents, likes, offline, playlists, mixes] = await Promise.all([
    fetchRecents(RECENT_LIMIT),
    fetchLikes(),
    fetchLocalLibrary(),
    fetchPlaylists(),
    loadMixes().catch(() => []),
  ]);
  // What the car was shown for each mix: a tap resolves against this, as a recompute may reorder or drop the song.
  for (const m of mixes) listCache.set(mixList(m.id), { at: Date.now(), tracks: m.tracks });
  const onServer = serverPlaylists();
  const playlistNodes: AutoNode[] = [];
  for (const row of playlists.rows) {
    const { tracks } = await fetchPlaylist(row.id);
    const list = playlistList(row.id);
    playlistNodes.push({
      id: list,
      title: row.name,
      sub: row.track_count === 1 ? '1 song' : `${row.track_count} songs`,
      art: coverOf(tracks),
      kind: 'playlist',
      kids: trackNodes(list, tracks, true),
    });
  }
  if (onServer.items.length) {
    // Two groups in the folder: the phone's playlists, then the server's.
    for (const n of playlistNodes) n.group = 'Your playlists';
    playlistNodes.push(...onServer.items.map((p) => serverPlaylistNode(p, onServer.base)));
  }
  const server = !!getServerBase();
  const home: AutoNode[] = [
    ...recentAlbums(recents.map((t) => resolveTrack(t)), JUMP_BACK_ALBUMS).map((a) => albumNode(a, 'Jump back in')),
    ...mixes.map((m) => ({
      id: mixList(m.id),
      title: m.title,
      sub: m.description,
      art: coverOf(m.tracks),
      kind: 'playlist' as const,
      group: 'Made for you',
      kids: trackNodes(mixList(m.id), m.tracks, true),
    })),
    ...trackNodes(LISTS.recent, recents.slice(0, RECENT_SHOWN), false, 'Recently played'),
  ];
  if (server) home.push({ id: LISTS.newest, title: 'New on server', sub: 'Recently added songs', lazy: true, group: 'More' });
  if (!home.length) home.push({ id: `${LISTS.liked}${SEP}${SHUFFLE}`, title: 'Shuffle your liked songs', play: true });
  return [
    { id: TABS.home, title: 'Home', style: 'grid', kids: home },
    {
      id: TABS.library,
      title: 'Library',
      style: 'list',
      kids: [
        { id: LISTS.liked, title: 'Liked songs', sub: likes.length === 1 ? '1 song' : `${likes.length} songs`, art: coverOf(likes), kids: trackNodes(LISTS.liked, likes, true) },
        { id: LISTS.playlists, title: 'Playlists', sub: playlistNodes.length === 1 ? '1 playlist' : `${playlistNodes.length} playlists`, style: 'grid', kids: playlistNodes },
        { id: LISTS.offline, title: 'Downloads', sub: offline.length === 1 ? '1 song' : `${offline.length} songs`, kids: trackNodes(LISTS.offline, offline, true) },
      ],
    },
    { id: TABS.albums, title: 'Albums', style: 'grid', lazy: true },
    { id: TABS.artists, title: 'Artists', style: 'list', lazy: true },
  ];
}

/** Everything a published tree needs besides the nodes: the header for server covers. */
function treePayload(tree: AutoNode[]): string {
  const base = getServerBase();
  const token = settingsStore.getState().accessToken;
  // Subsonic covers carry their auth in the URL; a Blednify server takes the listen token as a header.
  const auth = base && token && !getSubsonic() ? `Bearer ${token}` : undefined;
  return JSON.stringify({ tree, auth, authBase: auth ? base : undefined });
}

let publishTimer: ReturnType<typeof setTimeout> | null = null;
let publishing = false;
let publishAgain = false;
/** Last snapshot handed to native; an unchanged tree isn't parsed and written again. */
let lastPublished = '';

async function publish() {
  if (!native) return;
  if (publishing) {
    publishAgain = true;
    return;
  }
  publishing = true;
  try {
    const json = treePayload(await buildTree());
    if (json !== lastPublished) {
      native.setAutoLibrary(json);
      lastPublished = json;
    }
  } catch (e) {
    console.warn('[auto] could not publish library', errorMessage(e));
  } finally {
    publishing = false;
    if (publishAgain) {
      publishAgain = false;
      void publish();
    }
  }
}

let publishDue = 0;

/** Publish after `delay`; an earlier pending publish wins, so a slow schedule never postpones a fast one. */
function schedulePublish(delay = PUBLISH_DEBOUNCE_MS) {
  const due = Date.now() + delay;
  if (publishTimer) {
    if (publishDue <= due && delay !== PUBLISH_DEBOUNCE_MS) return;
    clearTimeout(publishTimer);
  }
  publishDue = due;
  publishTimer = setTimeout(() => {
    publishTimer = null;
    void publish();
  }, delay);
}

// --- Lists (shared by browsing and playing) ----------------------------------------------------

const listCache = new Map<string, { at: number; tracks: AppTrack[] }>();

const remoteTracks = (items: readonly ApiTrack[], base: string) => items.map((t) => resolveTrack(fromApiTrack(t, base)));

async function serverSearch(q: string, limit: number): Promise<ApiSearch | null> {
  const base = getServerBase();
  if (!base) return null;
  try {
    return await apiGet<ApiSearch>(base, `/api/search${queryString({ q, limit })}`, undefined, 8_000);
  } catch (e) {
    console.warn('[auto] server search failed', errorMessage(e));
    return null;
  }
}

async function loadTracks(list: string): Promise<AppTrack[]> {
  const base = getServerBase();
  if (list === LISTS.recent) return fetchRecents(RECENT_LIMIT);
  if (list === LISTS.liked) return fetchLikes();
  if (list === LISTS.offline) return fetchLocalLibrary();
  if (list.startsWith('pl:')) return (await fetchPlaylist(list.slice(3))).tracks;
  if (list.startsWith('mix:')) return (await loadMixes()).find((m) => mixList(m.id) === list)?.tracks ?? [];
  if (list.startsWith('spl:')) {
    if (!base) return [];
    return remoteTracks((await fetchServerPlaylist(base, list.slice(4))).tracks, base);
  }
  if (list === LISTS.newest) {
    if (!base) return [];
    const page = await apiGet<ApiPage<ApiTrack>>(base, `/api/tracks${queryString({ sort: 'added', limit: NEW_LIMIT })}`);
    return remoteTracks(page.items, base);
  }
  if (list.startsWith('?')) {
    const q = list.slice(1).trim();
    const found = await serverSearch(q, SEARCH_LIMIT);
    return dedupeByKey([...(found && base ? remoteTracks(found.tracks, base) : []), ...(await searchLocal(q, SEARCH_LIMIT))]);
  }
  const entity = parseEntityList(list);
  if (!entity) return [];
  if (entity.origin === 'local') {
    return entity.kind === 'album' ? fetchLocalAlbumTracks('local', entity.id) : fetchLocalArtistTracks('local', entity.id);
  }
  if (!base) return [];
  const path = entity.kind === 'album' ? `/api/albums/${encodeURIComponent(entity.id)}` : `/api/artists/${encodeURIComponent(entity.id)}`;
  const detail = await apiGet<{ tracks: ApiTrack[] }>(base, path);
  return remoteTracks(detail.tracks, base);
}

/** The tracks of a list, from the copy the car was shown when it is recent. */
async function listTracks(list: string, fresh = false): Promise<AppTrack[]> {
  const hit = listCache.get(list);
  if (!fresh && hit && Date.now() - hit.at < LIST_CACHE_MS) return hit.tracks;
  const tracks = dedupeByKey(await loadTracks(list)).map((t) => resolveTrack(t));
  listCache.set(list, { at: Date.now(), tracks });
  return tracks;
}

// --- Lazy folders ------------------------------------------------------------------------------

async function allAlbums(): Promise<AlbumView[]> {
  const base = getServerBase();
  const local = albumsFromTracks(await fetchLocalLibrary()).filter((a) => a.origin === 'local');
  if (!base) return local;
  try {
    const page = await apiGet<ApiPage<ApiAlbum>>(base, `/api/albums${queryString({ limit: ALBUM_LIMIT })}`);
    return [...page.items.map((a) => fromApiAlbum(a, base)), ...local];
  } catch (e) {
    console.warn('[auto] albums failed', errorMessage(e));
    return local;
  }
}

async function allArtists(): Promise<ArtistView[]> {
  const base = getServerBase();
  const local = artistsFromTracks(await fetchLocalLibrary()).filter((a) => a.origin === 'local');
  if (!base) return local;
  try {
    const page = await apiGet<ApiPage<ApiArtist>>(base, `/api/artists${queryString({ limit: ARTIST_LIMIT })}`);
    return [...page.items.map((a) => fromApiArtist(a, base)), ...local];
  } catch (e) {
    console.warn('[auto] artists failed', errorMessage(e));
    return local;
  }
}

const byName = <T>(items: T[], name: (t: T) => string) => [...items].sort((a, b) => name(a).localeCompare(name(b), undefined, { sensitivity: 'base' }));

/** Children of a lazy folder (a tab, an album, an artist, a server playlist, "New on server" or a search). */
export async function browse(parent: string): Promise<AutoNode[]> {
  if (parent === TABS.albums) return byName(await allAlbums(), (a) => a.title).map((a) => albumNode(a));
  if (parent === TABS.artists) return byName(await allArtists(), (a) => a.name).map(artistNode);
  if (parent === LISTS.newest || parent.startsWith('spl:')) return trackNodes(parent, await listTracks(parent, true), true);
  if (parent.startsWith('?')) {
    const q = parent.slice(1).trim();
    const found = await serverSearch(q, SEARCH_LIMIT);
    const base = getServerBase();
    const nodes = trackNodes(parent, await listTracks(parent, true), false, 'Songs');
    if (found && base) {
      nodes.push(...found.albums.slice(0, 10).map((a) => albumNode(fromApiAlbum(a, base), 'Albums')));
      nodes.push(...found.artists.slice(0, 10).map((a) => ({ ...artistNode(fromApiArtist(a, base)), group: 'Artists' })));
    }
    return nodes;
  }
  const entity = parseEntityList(parent);
  if (entity) {
    const tracks = await listTracks(parent, true);
    if (entity.kind === 'album') {
      const sorted = [...tracks].sort((a, b) => (a.discNumber ?? 0) - (b.discNumber ?? 0) || (a.trackNumber ?? 0) - (b.trackNumber ?? 0));
      listCache.set(parent, { at: Date.now(), tracks: sorted });
      return trackNodes(parent, sorted, true);
    }
    return trackNodes(parent, tracks, true);
  }
  return [];
}

async function answerBrowse(parent: string) {
  let items: AutoNode[] = [];
  try {
    await startCore();
    items = await browse(parent);
  } catch (e) {
    console.warn('[auto] browse failed', parent, errorMessage(e));
    // Usually no signal in the car; downloads play without one.
    items = [{ id: `${LISTS.offline}${SEP}${SHUFFLE}`, title: "Couldn't reach your server", sub: 'Shuffle your downloads instead', play: true }];
  }
  native?.setAutoChildren(JSON.stringify({ parent, items }));
}

// --- Requests from the car ---------------------------------------------------------------------

async function playFromList(list: string, key: string) {
  let tracks = await listTracks(list);
  if (!tracks.length) return;
  if (key === SHUFFLE) {
    player.playTracks(tracks, undefined, { shuffle: true });
    return;
  }
  let at = tracks.findIndex((t) => t.key === key);
  if (at < 0) {
    // Not in the copy the car saw: recompute once. Still missing (it was removed): play nothing rather than song 1.
    tracks = await listTracks(list, true);
    at = tracks.findIndex((t) => t.key === key);
    if (at < 0) return;
  }
  player.playTracks(tracks, at);
}

/** Voice: "play <query> on Blednify". An empty query means "play something". */
async function playSearch(query: string) {
  const q = query.trim();
  if (!q) {
    await resume();
    return;
  }
  const found = await listTracks(`?${q}`, true);
  if (found.length) player.playTracks(found, 0);
}

async function resume() {
  if (playerStore.getState().current) {
    player.play();
    return;
  }
  await playFromList(LISTS.liked, SHUFFLE);
}

// --- Like button --------------------------------------------------------------------------------

/** What native was last told (`<0|1><key>`), so unrelated store updates don't call into native. */
let shownLike: string | null = null;

function pushLikeState() {
  if (!native) return;
  const key = playerStore.getState().current?.key ?? null;
  const liked = key !== null && libIndex.getState().liked.has(key);
  const shown = `${liked ? 1 : 0}${key ?? ''}`;
  if (shown === shownLike) return;
  shownLike = shown;
  native.setLikeState(key, liked);
}

/** `like` request: `1<key>` likes the song, `0<key>` unlikes it (native already flipped its icon). */
function parseLikeRequest(value: string): { liked: boolean; key: string } | null {
  const flag = value[0];
  const key = value.slice(1);
  return (flag === '1' || flag === '0') && key ? { liked: flag === '1', key } : null;
}

async function setLikeFromControls(value: string) {
  try {
    const want = parseLikeRequest(value);
    // Before the library index has loaded we can't tell a like from an unlike.
    if (!want || !libIndex.getState().ready) return;
    const { current, queue } = playerStore.getState();
    const track = current?.key === want.key ? current : queue.find((t) => t.key === want.key);
    if (!track || libIndex.getState().liked.has(want.key) === want.liked) return;
    await toggleLike(track);
    // The car's Liked songs folder; timers (the usual debounced publish) may not run right now.
    void publish();
  } finally {
    // Native guessed the new state; confirm it, or put it back if nothing changed.
    shownLike = null;
    pushLikeState();
  }
}

async function handle(r: AutoRequest) {
  if (r.type === 'browse') return answerBrowse(r.value);
  try {
    await startCore();
    // A car connected. Publish right away: without an activity (the car woke the app) JS timers don't run.
    if (r.type === 'refresh') return await publish();
    if (r.type === 'resume') return await resume();
    if (r.type === 'search') return await playSearch(r.value);
    if (r.type === 'like') return await setLikeFromControls(r.value);
    const id = splitPlayId(r.value);
    if (id) await playFromList(id.list, id.key);
  } catch (e) {
    console.warn('[auto] request failed', r, errorMessage(e));
  }
}

// --- Wiring ------------------------------------------------------------------------------------

if (native) {
  native.addListener('onAutoRequest', (r) => void handle(r));
  // Requests that arrived before JS was listening (the car started the app).
  for (const r of native.takeAutoRequests()) void handle(r);

  // The heart in the media controls follows the current song and its like state (sync, so headless too).
  pushLikeState();
  playerStore.subscribe(pushLikeState);
  libIndex.subscribe(pushLikeState);

  whenCoreReady(() => schedulePublish(FIRST_PUBLISH_DELAY_MS));
  onInvalidate((keys) => {
    const lib = keys.filter((k) => k[0] === libKeys.all[0]);
    if (!lib.length) return;
    const recentsOnly = lib.every((k) => k[1] === libKeys.recents[1]);
    schedulePublish(recentsOnly ? RECENTS_DEBOUNCE_MS : PUBLISH_DEBOUNCE_MS);
  });
  // A new server (or login) changes covers, albums and artists.
  settingsStore.subscribe((s, prev) => {
    if (s.serverUrl === prev.serverUrl && s.accessToken === prev.accessToken && s.subsonic === prev.subsonic) return;
    listCache.clear();
    serverPlaylistsCache = null;
    schedulePublish();
  });
}
