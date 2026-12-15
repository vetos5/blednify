// Pruning (core/prune.ts) deletes things, so these tests pin what it must keep: songs the server still has or only
// lost a moment ago, downloaded songs, the phone's own songs, and everything when the server can't be asked.
// Real SQLite with the real migrations; a fake server for /api/tracks/gone and /lookup.
import { beforeEach, describe, expect, mock, test } from 'bun:test';

import type { AppTrack } from '../../src/core/types';
import { sharedDb } from './sqlite-adapter';

mock.module('expo-sqlite', () => ({ openDatabaseAsync: async () => sharedDb }));

let base = 'https://prune-0.example.com';
const store = new Map<string, string | number>();
mock.module('../../src/core/settings', () => ({
  getServerBase: () => base,
  getSubsonic: () => null,
  getJellyfin: () => null,
  isBlednifyServer: () => true,
  remoteUserOf: () => '',
  getJellyfinDeviceId: () => 'test-device',
  useServerBase: () => base,
  normalizeServerUrl: (u: string) => u,
  settingsStore: { getState: () => ({ serverUrl: base, accessToken: 'tok' }), subscribe: () => () => {} },
  kv: {
    getString: (k: string) => (typeof store.get(k) === 'string' ? (store.get(k) as string) : undefined),
    getNumber: (k: string) => (typeof store.get(k) === 'number' ? (store.get(k) as number) : undefined),
    set: (k: string, v: string | number) => void store.set(k, v),
    remove: (k: string) => void store.delete(k),
  },
}));
const downloaded = new Map<string, { file: string; art: string | null }>();
mock.module('../../src/core/lib-index', () => ({
  libIndex: { getState: () => ({ ready: true, liked: new Set(), downloads: downloaded }), setState: () => {}, subscribe: () => () => {} },
  loadLibIndexAgain: async () => {},
  setLiked: () => {},
  setDownload: () => {},
  setDownloads: () => {},
}));
const deletedFiles: string[] = [];
mock.module('../../src/core/paths', () => ({
  absUri: (rel: string | null) => (rel ? `file:///docs/${rel}` : null),
  relUri: (abs: string | null) => (abs ? abs.replace('file:///docs/', '') : null),
  deleteQuietly: (rel: string) => void deletedFiles.push(rel),
  DIRS: {},
  docUri: () => '',
  ensureDir: () => {},
  fileAt: () => ({}),
}));
let queuedKeys: string[] = [];
const droppedFromQueue: string[][] = [];
const renamedQueued: Map<string, string>[] = [];
mock.module('../../src/core/downloads', () => ({
  dropQueuedDownloads: (keys: readonly string[]) => void droppedFromQueue.push([...keys]),
  queuedDownloadKeys: () => queuedKeys,
  renameQueuedDownloads: (m: Map<string, string>) => void renamedQueued.push(m),
}));
const removedFromPlayQueue: Set<string>[] = [];
const updatedInPlayQueue: Map<string, AppTrack>[] = [];
mock.module('../../src/core/player/engine', () => ({
  removeKeysFromQueue: (keys: Set<string>) => void removedFromPlayQueue.push(keys),
  updateQueueTracks: (m: Map<string, AppTrack>) => void updatedInPlayQueue.push(m),
}));

const { getDb } = await import('../../src/core/db');
const { GONE_GRACE_MS } = await import('../../src/core/gone-grace');
const { playerStore } = await import('../../src/core/player/store');
const P = await import('../../src/core/prune');

// --- A fake server -------------------------------------------------------------------------------------------

let gone = new Set<string>();
let moved: Record<string, string> = {};
/** What /lookup says about a song's info (absent: the server doesn't list it). */
let lookup = new Map<string, Record<string, unknown>>();
let goneStatus: ((chunk: number) => number) | null = null;
let lookupStatus = 200;
const asked: { path: string; ids: string[] }[] = [];

globalThis.fetch = (async (url: string) => {
  const u = new URL(url);
  const ids = (u.searchParams.get('ids') ?? '').split(',').filter(Boolean);
  asked.push({ path: u.pathname, ids });
  const json = (status: number, v: unknown) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } });
  if (u.pathname === '/api/tracks/gone') {
    const status = goneStatus ? goneStatus(asked.filter((a) => a.path === '/api/tracks/gone').length - 1) : 200;
    if (status !== 200) return json(status, { error: 'nope' });
    return json(200, { gone: ids.filter((i) => gone.has(i)), moved: Object.fromEntries(ids.filter((i) => i in moved).map((i) => [i, moved[i]])) });
  }
  if (u.pathname === '/api/tracks/lookup') {
    if (lookupStatus !== 200) return json(lookupStatus, { error: 'nope' });
    return json(200, { items: ids.filter((i) => lookup.has(i)).map((i) => ({ id: i, ...lookup.get(i) })) });
  }
  throw new Error(`unexpected request ${url}`);
}) as unknown as typeof fetch;

// --- Helpers -------------------------------------------------------------------------------------------------

let n = 0;
const info = (id: string, over: Record<string, unknown> = {}) => ({ title: `T ${id}`, artist: 'A', album: 'Al', albumId: 'al', artistId: 'ar', edited: false, ...over });
const trackJson = (key: string, over: Record<string, unknown> = {}) => JSON.stringify({ key, id: key.slice(2), origin: key.startsWith('r:') ? 'remote' : 'local', ...info(key.slice(2)), ...over });

async function reset() {
  const db = await getDb();
  for (const t of ['playlist_tracks', 'playlists', 'likes', 'recents', 'downloads', 'sync_tombstones']) await db.runAsync(`DELETE FROM ${t}`);
  store.clear();
  downloaded.clear();
  deletedFiles.length = 0;
  droppedFromQueue.length = 0;
  renamedQueued.length = 0;
  removedFromPlayQueue.length = 0;
  updatedInPlayQueue.length = 0;
  queuedKeys = [];
  gone = new Set();
  moved = {};
  lookup = new Map();
  goneStatus = null;
  lookupStatus = 200;
  asked.length = 0;
  playerStore.setState({ queue: [] });
  // A new server each test: prune remembers per server that it doesn't support /gone or /lookup.
  base = `https://prune-${++n}.example.com`;
}
const like = async (key: string, at = 1) => (await getDb()).runAsync('INSERT INTO likes (key, track, liked_at) VALUES (?, ?, ?)', key, trackJson(key), at);
const recent = async (key: string) => (await getDb()).runAsync('INSERT INTO recents (key, track, played_at) VALUES (?, ?, 1)', key, trackJson(key));
const playlist = async (id: string, keys: string[]) => {
  const db = await getDb();
  await db.runAsync('INSERT INTO playlists (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)', id, id, new Date(1).toISOString(), new Date(1).toISOString());
  let pos = 0;
  for (const k of keys) await db.runAsync('INSERT INTO playlist_tracks (playlist_id, position, key, track) VALUES (?, ?, ?, ?)', id, pos++, k, trackJson(k));
};
const download = async (key: string, file: string, art: string | null = null) => {
  await (await getDb()).runAsync('INSERT INTO downloads (key, track, album_id, artist_id, file, art, size_bytes, completed_at) VALUES (?, ?, ?, ?, ?, ?, 1, 1)', key, trackJson(key), 'al', 'ar', file, art);
  downloaded.set(key, { file, art });
};
const keysIn = async (table: 'likes' | 'recents' | 'downloads') => (await (await getDb()).getAllAsync<{ key: string }>(`SELECT key FROM ${table} ORDER BY key`)).map((r) => r.key);
const plKeys = async (id: string) => (await (await getDb()).getAllAsync<{ key: string }>('SELECT key FROM playlist_tracks WHERE playlist_id = ? ORDER BY position', id)).map((r) => r.key);
const seen = () => JSON.parse((store.get('prune.goneSeen') as string | undefined) ?? '{}') as Record<string, number>;
const longAgo = () => Date.now() - GONE_GRACE_MS - 60_000;

beforeEach(reset);

// --- What it must keep -----------------------------------------------------------------------------------

describe('songs the server reports deleted', () => {
  test('are kept on the first sighting and only noted, so a drive that was unmounted for a while costs nothing', async () => {
    await like('r:a');
    await recent('r:a');
    await playlist('p', ['r:a', 'r:b']);
    gone = new Set(['a']);
    expect(await P.pruneGoneTracks(true)).toBe(0);
    expect(await keysIn('likes')).toEqual(['r:a']);
    expect(await keysIn('recents')).toEqual(['r:a']);
    expect(await plKeys('p')).toEqual(['r:a', 'r:b']);
    expect(Object.keys(seen())).toEqual(['r:a']);
    expect(removedFromPlayQueue).toEqual([]);
  });

  test('are dropped from likes, recents, playlists and the queue once they stayed gone for the grace period', async () => {
    await like('r:a');
    await like('r:keep');
    await recent('r:a');
    await playlist('p', ['r:x', 'r:a', 'r:y']);
    gone = new Set(['a']);
    store.set('prune.goneSeen', JSON.stringify({ 'r:a': longAgo() }));
    expect(await P.pruneGoneTracks(true)).toBe(1);
    expect(await keysIn('likes')).toEqual(['r:keep']);
    expect(await keysIn('recents')).toEqual([]);
    // The playlist closes up around it.
    const db = await getDb();
    expect(await db.getAllAsync('SELECT key, position FROM playlist_tracks WHERE playlist_id = ? ORDER BY position', 'p')).toEqual([
      { key: 'r:x', position: 0 },
      { key: 'r:y', position: 1 },
    ]);
    expect(await db.getAllAsync('SELECT kind, id FROM sync_tombstones')).toEqual([{ kind: 'like', id: 'r:a' }]);
    expect([...removedFromPlayQueue[0]!]).toEqual(['r:a']);
    expect(droppedFromQueue).toEqual([['r:a']]);
    expect(seen()).toEqual({});
    // Nothing it did touches a file.
    expect(deletedFiles).toEqual([]);
  });

  test('are never dropped while downloaded, however long they have been gone: they play offline', async () => {
    await like('r:dl');
    await playlist('p', ['r:dl']);
    await download('r:dl', 'music/dl.mp3', 'art/dl.jpg');
    gone = new Set(['dl']);
    store.set('prune.goneSeen', JSON.stringify({ 'r:dl': longAgo() }));
    expect(await P.pruneGoneTracks(true)).toBe(0);
    expect(await keysIn('likes')).toEqual(['r:dl']);
    expect(await plKeys('p')).toEqual(['r:dl']);
    expect(await keysIn('downloads')).toEqual(['r:dl']);
    expect(deletedFiles).toEqual([]);
    expect(seen()).toEqual({});
  });

  test('that come back before the grace period ends are forgotten, never dropped', async () => {
    await like('r:a');
    store.set('prune.goneSeen', JSON.stringify({ 'r:a': longAgo() }));
    gone = new Set(); // the drive is mounted again
    expect(await P.pruneGoneTracks(true)).toBe(0);
    expect(await keysIn('likes')).toEqual(['r:a']);
    expect(seen()).toEqual({});
  });
});

describe('what it never asks about or touches', () => {
  test('the phone’s own songs are not sent to the server and keep their place in likes and playlists', async () => {
    await like('l:mine');
    await like('r:a');
    await playlist('p', ['l:mine', 'r:a']);
    gone = new Set(['a', 'mine']);
    store.set('prune.goneSeen', JSON.stringify({ 'r:a': longAgo(), 'l:mine': longAgo() }));
    await P.pruneGoneTracks(true);
    const goneAsked = asked.filter((a) => a.path === '/api/tracks/gone').flatMap((a) => a.ids);
    expect(goneAsked).toEqual(['a']);
    expect(await keysIn('likes')).toEqual(['l:mine']);
    expect(await plKeys('p')).toEqual(['l:mine']);
  });

  test('songs in the play queue and the download queue count as referenced, so a move is followed there too', async () => {
    playerStore.setState({ queue: [{ key: 'r:q', origin: 'remote' }] as unknown as AppTrack[] });
    queuedKeys = ['r:dq', 'l:ignored'];
    await P.pruneGoneTracks(true);
    expect(asked.find((a) => a.path === '/api/tracks/gone')!.ids.sort()).toEqual(['dq', 'q']);
  });

  test('no server means no requests and no changes', async () => {
    await like('r:a');
    store.set('prune.goneSeen', JSON.stringify({ 'r:a': longAgo() }));
    gone = new Set(['a']);
    base = '';
    expect(await P.pruneGoneTracks(true)).toBe(0);
    expect(asked).toEqual([]);
    expect(await keysIn('likes')).toEqual(['r:a']);
  });

  test('a server that does not answer drops nothing and leaves the bookkeeping alone', async () => {
    await like('r:a');
    const before = JSON.stringify({ 'r:a': longAgo() });
    store.set('prune.goneSeen', before);
    gone = new Set(['a']);
    goneStatus = () => 500;
    expect(await P.pruneGoneTracks(true)).toBe(0);
    expect(await keysIn('likes')).toEqual(['r:a']);
    expect(store.get('prune.goneSeen')).toBe(before);
  });

  test('an old server without /gone (404) drops nothing and is not asked again until the server changes', async () => {
    await like('r:a');
    gone = new Set(['a']);
    store.set('prune.goneSeen', JSON.stringify({ 'r:a': longAgo() }));
    goneStatus = () => 404;
    expect(await P.pruneGoneTracks(true)).toBe(0);
    expect(await keysIn('likes')).toEqual(['r:a']);
    asked.length = 0;
    expect(await P.pruneGoneTracks(true)).toBe(0);
    expect(asked.filter((a) => a.path === '/api/tracks/gone')).toEqual([]);
  });

  test('a check that failed half-way does not restart the grace of songs it did not get to', async () => {
    // 250 liked songs: the first request of 200 answers, the second fails.
    const db = await getDb();
    for (let i = 0; i < 250; i++) await db.runAsync('INSERT INTO likes (key, track, liked_at) VALUES (?, ?, ?)', `r:s${String(i).padStart(3, '0')}`, '{}', i);
    gone = new Set(['s000']);
    goneStatus = (chunk) => (chunk === 0 ? 200 : 500);
    // s240 was reported gone earlier, in a part of the library this run didn't reach.
    const earlier = longAgo();
    store.set('prune.goneSeen', JSON.stringify({ 'r:s240': earlier }));
    expect(await P.pruneGoneTracks(true)).toBe(0);
    expect(seen()['r:s240']).toBe(earlier);
    expect(Object.keys(seen()).sort()).toEqual(['r:s000', 'r:s240']);
    expect((await keysIn('likes')).length).toBe(250);
  });

  test('is throttled: a second run within five minutes asks nothing unless forced', async () => {
    base = 'https://prune-throttle.example.com';
    await like('r:a');
    await P.pruneGoneTracks(true);
    asked.length = 0;
    expect(await P.pruneGoneTracks()).toBe(0);
    expect(asked).toEqual([]);
    await P.pruneGoneTracks(true);
    expect(asked.length).toBeGreaterThan(0);
  });
});

// --- Moves -----------------------------------------------------------------------------------------------

describe('songs the server moved', () => {
  test('every copy follows the new id and no file is deleted', async () => {
    await like('r:old', 5);
    await recent('r:old');
    await playlist('p', ['r:a', 'r:old', 'r:b']);
    await download('r:old', 'music/old.mp3', 'art/old.jpg');
    moved = { old: 'new' };
    expect(await P.pruneGoneTracks(true)).toBe(1);
    expect(await keysIn('likes')).toEqual(['r:new']);
    expect(await keysIn('recents')).toEqual(['r:new']);
    expect(await plKeys('p')).toEqual(['r:a', 'r:new', 'r:b']);
    expect(await keysIn('downloads')).toEqual(['r:new']);
    const row = await (await getDb()).getFirstAsync<{ file: string; art: string; track: string }>('SELECT file, art, track FROM downloads');
    expect(row).toMatchObject({ file: 'music/old.mp3', art: 'art/old.jpg' });
    expect(JSON.parse(row!.track)).toMatchObject({ key: 'r:new', id: 'new' });
    expect(deletedFiles).toEqual([]);
    expect([...renamedQueued[0]!]).toEqual([['r:old', 'r:new']]);
  });

  test('a duplicate download of the same song is the only thing whose file is deleted, and never the one it keeps', async () => {
    await download('r:old', 'music/old.mp3', 'art/old.jpg');
    await download('r:new', 'music/new.mp3', 'art/new.jpg');
    moved = { old: 'new' };
    await P.pruneGoneTracks(true);
    expect(await keysIn('downloads')).toEqual(['r:new']);
    expect(deletedFiles.sort()).toEqual(['art/old.jpg', 'music/old.mp3']);
  });

  test('when both ids point at the same file it is kept', async () => {
    await download('r:old', 'music/same.mp3');
    await download('r:new', 'music/same.mp3');
    moved = { old: 'new' };
    await P.pruneGoneTracks(true);
    expect(await keysIn('downloads')).toEqual(['r:new']);
    expect(deletedFiles).toEqual([]);
  });

  test('a song liked under both ids ends up liked once, under the new id', async () => {
    await like('r:old', 9);
    await like('r:new', 3);
    moved = { old: 'new' };
    await P.pruneGoneTracks(true);
    expect(await keysIn('likes')).toEqual(['r:new']);
  });

  test('a nonsense answer (same id, empty id) moves nothing', async () => {
    await like('r:a');
    moved = { a: 'a' };
    expect(await P.pruneGoneTracks(true)).toBe(0);
    moved = { a: '' };
    expect(await P.pruneGoneTracks(true)).toBe(0);
    expect(await keysIn('likes')).toEqual(['r:a']);
  });
});

// --- Stored copies follow the server's current info -----------------------------------------------------------

describe('refreshing stored copies', () => {
  test('a title or artist the server changed is rewritten in likes, recents, playlists and downloads; other fields stay', async () => {
    await like('r:a');
    await recent('r:a');
    await playlist('p', ['r:a']);
    await download('r:a', 'music/a.mp3');
    lookup = new Map([['a', info('a', { title: 'Fixed title', artist: 'New artist', albumId: 'al2', artistId: 'ar2', edited: true })]]);
    await P.pruneGoneTracks(true);
    for (const table of ['likes', 'recents', 'playlist_tracks', 'downloads']) {
      const row = await (await getDb()).getFirstAsync<{ track: string }>(`SELECT track FROM ${table}`);
      expect(JSON.parse(row!.track)).toMatchObject({ key: 'r:a', title: 'Fixed title', artist: 'New artist', albumId: 'al2', artistId: 'ar2', edited: true, album: 'Al' });
    }
    const dl = await (await getDb()).getFirstAsync('SELECT album_id, artist_id, file FROM downloads');
    expect(dl).toEqual({ album_id: 'al2', artist_id: 'ar2', file: 'music/a.mp3' });
    expect(updatedInPlayQueue.every((m) => m.size === 0)).toBe(true); // nothing in the play queue to update
  });

  test('copies saved before ReplayGain get the tags once, and follow a re-tag; a server without tags changes nothing', async () => {
    await like('r:a');
    await download('r:a', 'music/a.mp3');
    lookup = new Map([['a', info('a')]]); // an older server: no tag fields
    await P.pruneGoneTracks(true);
    expect(JSON.parse((await (await getDb()).getFirstAsync<{ track: string }>('SELECT track FROM likes'))!.track)).not.toHaveProperty('rgTrackGain');

    lookup = new Map([['a', info('a', { rgTrackGain: -6.5, rgTrackPeak: 0.98, rgAlbumGain: null, rgAlbumPeak: null })]]);
    await P.pruneGoneTracks(true);
    for (const table of ['likes', 'downloads']) {
      const row = await (await getDb()).getFirstAsync<{ track: string }>(`SELECT track FROM ${table}`);
      expect(JSON.parse(row!.track)).toMatchObject({ key: 'r:a', rgTrackGain: -6.5, rgTrackPeak: 0.98, rgAlbumGain: null, rgAlbumPeak: null, title: 'T a' });
    }
    // unchanged tags: nothing more is written
    const before = await (await getDb()).getAllAsync('SELECT * FROM likes');
    await P.pruneGoneTracks(true);
    expect(await (await getDb()).getAllAsync('SELECT * FROM likes')).toEqual(before);
  });

  test('nothing is written when the server’s info matches, and songs the server doesn’t list are left as they are', async () => {
    await like('r:same');
    await like('r:unlisted');
    const before = await (await getDb()).getAllAsync('SELECT * FROM likes ORDER BY key');
    lookup = new Map([['same', info('same')]]);
    await P.pruneGoneTracks(true);
    expect(await (await getDb()).getAllAsync('SELECT * FROM likes ORDER BY key')).toEqual(before);
  });

  test('a server without /lookup (404) changes nothing and is not asked again', async () => {
    await like('r:a');
    lookupStatus = 404;
    lookup = new Map([['a', info('a', { title: 'X' })]]);
    await P.pruneGoneTracks(true);
    expect(asked.filter((a) => a.path === '/api/tracks/lookup').length).toBe(1);
    await P.pruneGoneTracks(true);
    expect(asked.filter((a) => a.path === '/api/tracks/lookup').length).toBe(1);
    expect(JSON.parse((await (await getDb()).getFirstAsync<{ track: string }>('SELECT track FROM likes'))!.track).title).toBe('T a');
  });
});

describe('forgetTracks (deleting from this phone)', () => {
  test('drops the given keys at once, with no grace, and leaves the rest and every file', async () => {
    await like('r:a');
    await like('r:b');
    await playlist('p', ['r:a', 'r:b']);
    await download('r:a', 'music/a.mp3');
    await P.forgetTracks(['r:a']);
    expect(await keysIn('likes')).toEqual(['r:b']);
    expect(await plKeys('p')).toEqual(['r:b']);
    expect(await keysIn('downloads')).toEqual(['r:a']);
    expect(deletedFiles).toEqual([]);
    expect(droppedFromQueue).toEqual([['r:a']]);
    await P.forgetTracks([]);
    expect(droppedFromQueue.length).toBe(1);
  });
});
