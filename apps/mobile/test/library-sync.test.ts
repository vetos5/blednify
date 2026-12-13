// Library backup and restore (core/library-sync.ts): the part that protects "never lose the library". Runs the real
// sync against real SQLite (bun:sqlite behind expo-sqlite's method names, real migrations) and a fake /api/library
// that behaves like apps/server/src/user-library.ts (404 without a copy, 409 with the current copy on a stale push).
import { Database } from 'bun:sqlite';
import { beforeEach, describe, expect, mock, test } from 'bun:test';

const sql = new Database(':memory:');
sql.exec('PRAGMA foreign_keys = ON');
const adapter = {
  execAsync: async (s: string) => void sql.exec(s),
  getFirstAsync: async <T>(s: string, ...p: never[]) => (sql.query(s).get(...p) as T | null) ?? null,
  getAllAsync: async <T>(s: string, ...p: never[]) => sql.query(s).all(...p) as T[],
  runAsync: async (s: string, ...p: unknown[]) => void sql.query(s).run(...(p as never[])),
  withTransactionAsync: async (task: () => Promise<void>) => {
    sql.exec('BEGIN');
    try {
      await task();
      sql.exec('COMMIT');
    } catch (e) {
      sql.exec('ROLLBACK');
      throw e;
    }
  },
};
mock.module('expo-sqlite', () => ({ openDatabaseAsync: async () => adapter }));
mock.module('expo-crypto', () => ({
  randomUUID: () => '00000000-0000-4000-8000-000000000000',
  getRandomBytes: (n: number) => crypto.getRandomValues(new Uint8Array(n)),
}));

const BASE = 'https://music.example.com';
let serverBase = BASE;
let subsonic: { user: string } | null = null;
const store = new Map<string, string | number>();
mock.module('../src/core/settings', () => ({
  getServerBase: () => serverBase,
  getSubsonic: () => subsonic,
  useServerBase: () => serverBase,
  normalizeServerUrl: (u: string) => u,
  settingsStore: { getState: () => ({ serverUrl: serverBase, accessToken: 'tok' }), subscribe: () => () => {} },
  kv: {
    getString: (k: string) => (typeof store.get(k) === 'string' ? (store.get(k) as string) : undefined),
    getNumber: (k: string) => (typeof store.get(k) === 'number' ? (store.get(k) as number) : undefined),
    set: (k: string, v: string | number) => void store.set(k, v),
    remove: (k: string) => void store.delete(k),
  },
}));
let indexReloads = 0;
mock.module('../src/core/lib-index', () => ({
  libIndex: { getState: () => ({ ready: true, liked: new Set(), downloads: new Map() }), setState: () => {}, subscribe: () => () => {} },
  loadLibIndexAgain: async () => void indexReloads++,
}));

const { getDb } = await import('../src/core/db');
const L = await import('../src/core/library-sync');

// --- A fake server: one stored copy per library key -------------------------------------------------------------

type Copy = { version: number; data: unknown };
const copies = new Map<string, Copy>();
const calls: { method: string; key: string; body?: unknown }[] = [];
/** Runs once, after the next GET answered, to play another device pushing in between. */
let afterGet: (() => void) | null = null;

globalThis.fetch = (async (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => {
  expect(url).toBe(`${BASE}/api/library`);
  const key = init.headers['X-Library-Key']!;
  const body = init.body ? (JSON.parse(init.body) as { baseVersion: number; data: unknown }) : undefined;
  calls.push({ method: init.method, key, body });
  const json = (status: number, v: unknown) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } });
  const current = copies.get(key);
  if (init.method === 'GET') {
    const res = current ? json(200, current) : json(404, { error: 'no library stored for this key' });
    const after = afterGet;
    afterGet = null;
    after?.();
    return res;
  }
  if (body!.baseVersion !== (current?.version ?? 0)) return json(409, current ?? { version: 0, data: null });
  const next = { version: (current?.version ?? 0) + 1, data: body!.data };
  copies.set(key, next);
  return json(200, next);
}) as unknown as typeof fetch;

// --- Helpers ---------------------------------------------------------------------------------------------------

const KEY = 'ABCDEFGHJKMNPQRSTVWXYZ234';
const OTHER = 'ZZZZZZZZZZZZZZZZZZZZZZZZZ';
const track = (key: string) => JSON.stringify({ key, title: key });
const pl = (updatedAt: number, tracks: string[] = []) => ({ name: 'P', createdAt: 1, updatedAt, cover: null, importId: null, tracks });
const remoteDoc = (d: { playlists?: Record<string, unknown>; likes?: Record<string, unknown> }) => ({ v: 1, playlists: {}, likes: {}, ...d });

async function reset(key: string | null = KEY) {
  const db = await getDb();
  for (const t of ['playlist_tracks', 'playlists', 'likes', 'sync_tombstones']) await db.runAsync(`DELETE FROM ${t}`);
  copies.clear();
  calls.length = 0;
  store.clear();
  indexReloads = 0;
  afterGet = null;
  serverBase = BASE;
  subsonic = null;
  if (key) store.set('sync.libraryKey', key);
  L.librarySyncStore.setState({ key, status: 'off', error: null, lastSyncedAt: null });
}
const addLike = async (key: string, at: number) => (await getDb()).runAsync('INSERT INTO likes (key, track, liked_at) VALUES (?, ?, ?)', key, track(key), at);
const likeKeys = async () => (await (await getDb()).getAllAsync<{ key: string }>('SELECT key FROM likes ORDER BY key')).map((r) => r.key);
const addPlaylist = async (id: string, updatedAt: number, keys: string[]) => {
  const db = await getDb();
  await db.runAsync('INSERT INTO playlists (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)', id, 'P', new Date(1).toISOString(), new Date(updatedAt).toISOString());
  let pos = 0;
  for (const k of keys) await db.runAsync('INSERT INTO playlist_tracks (playlist_id, position, key, track) VALUES (?, ?, ?, ?)', id, pos++, k, track(k));
};
const playlistTracks = async (id: string) =>
  (await (await getDb()).getAllAsync<{ key: string }>('SELECT key FROM playlist_tracks WHERE playlist_id = ? ORDER BY position', id)).map((r) => r.key);
const tombstones = async () => (await getDb()).getAllAsync<{ kind: string; id: string; at: number }>('SELECT kind, id, at FROM sync_tombstones ORDER BY kind, id');
const server = (key = KEY) => copies.get(key)?.data as { playlists: Record<string, any>; likes: Record<string, any> } | undefined;

beforeEach(() => reset());

// --- Keys --------------------------------------------------------------------------------------------------

describe('library keys', () => {
  test('typed or pasted keys are normalised; anything that is not a 25-symbol key is refused', () => {
    expect(L.normalizeLibraryKey('abcde-fghjk-mnpqr-stvwx-yz234')).toBe(KEY);
    expect(L.normalizeLibraryKey(` ${KEY.toLowerCase()}\n`)).toBe(KEY);
    expect(L.normalizeLibraryKey(KEY.slice(0, 24))).toBeNull();
    expect(L.normalizeLibraryKey(KEY + 'A')).toBeNull();
    // 0, O, 1, I, L and U are not in the alphabet.
    for (const bad of ['0', 'O', '1', 'I', 'L', 'U']) expect(L.normalizeLibraryKey(KEY.slice(0, 24) + bad)).toBeNull();
    expect(L.normalizeLibraryKey('')).toBeNull();
  });

  test('a key is shown in groups of five and survives a round trip through the display form', () => {
    expect(L.formatLibraryKey(KEY)).toBe('ABCDE-FGHJK-MNPQR-STVWX-YZ234');
    expect(L.normalizeLibraryKey(L.formatLibraryKey(KEY))).toBe(KEY);
  });

  test('the first start makes a valid key and keeps it', () => {
    L.librarySyncStore.setState({ key: null });
    store.clear();
    L.startLibrarySync();
    const key = L.librarySyncStore.getState().key!;
    expect(L.normalizeLibraryKey(key)).toBe(key);
    expect(store.get('sync.libraryKey')).toBe(key);
  });
});

// --- Backup ------------------------------------------------------------------------------------------------

describe('backing up', () => {
  test('the device library becomes the first server copy (baseVersion 0)', async () => {
    await addLike('r:1', 10);
    await addPlaylist('p1', 20, ['r:1', 'r:2']);
    await L.syncLibrary();
    expect(L.librarySyncStore.getState()).toMatchObject({ status: 'ok', error: null });
    const put = calls.find((c) => c.method === 'PUT')!;
    expect((put.body as { baseVersion: number }).baseVersion).toBe(0);
    expect(server()!.likes['r:1']).toEqual({ at: 10, track: track('r:1') });
    expect(server()!.playlists.p1).toMatchObject({ name: 'P', updatedAt: 20, tracks: [track('r:1'), track('r:2')] });
  });

  test('nothing is pushed when the server already has exactly this library', async () => {
    await addLike('r:1', 10);
    await L.syncLibrary();
    calls.length = 0;
    await L.syncLibrary();
    expect(calls.map((c) => c.method)).toEqual(['GET']);
  });

  test('the key travels in a header and the library never changes without a key, a server or on Subsonic', async () => {
    await addLike('r:1', 10);
    await L.syncLibrary();
    expect(calls.every((c) => c.key === KEY)).toBe(true);
    for (const off of [() => reset(null), () => ((serverBase = ''), void 0), () => ((subsonic = { user: 'u' }), void 0)]) {
      await reset();
      await addLike('r:1', 10);
      await off();
      calls.length = 0;
      await L.syncLibrary();
      expect(L.librarySyncStore.getState().status).toBe('off');
      expect(calls).toEqual([]);
    }
  });
});

// --- Merging with the server -------------------------------------------------------------------------------

describe('merging', () => {
  test('songs and playlists only the server has arrive on the device, and the device keeps its own', async () => {
    await addLike('r:mine', 10);
    await addPlaylist('mine', 10, ['r:mine']);
    copies.set(KEY, { version: 3, data: remoteDoc({ likes: { 'r:theirs': { at: 5, track: track('r:theirs') } }, playlists: { theirs: pl(7, [track('r:theirs')]) } }) });
    await L.syncLibrary();
    expect(await likeKeys()).toEqual(['r:mine', 'r:theirs']);
    expect(await playlistTracks('theirs')).toEqual(['r:theirs']);
    expect(await playlistTracks('mine')).toEqual(['r:mine']);
    // Pushed on top of version 3, with both.
    expect(copies.get(KEY)!.version).toBe(4);
    expect(Object.keys(server()!.likes).sort()).toEqual(['r:mine', 'r:theirs']);
    expect(indexReloads).toBeGreaterThan(0);
  });

  test('a newer playlist replaces the device copy track for track, a newer device copy wins the other way', async () => {
    await addPlaylist('a', 100, ['r:1']);
    await addPlaylist('b', 1, ['r:1']);
    copies.set(KEY, { version: 1, data: remoteDoc({ playlists: { a: pl(50, [track('r:9')]), b: pl(9, [track('r:2'), track('r:3')]) } }) });
    await L.syncLibrary();
    expect(await playlistTracks('a')).toEqual(['r:1']);
    expect(await playlistTracks('b')).toEqual(['r:2', 'r:3']);
    expect(server()!.playlists.a.tracks).toEqual([track('r:1')]);
  });

  test('a like removed on the server (tombstone) is removed here; a newer like here survives an older tombstone', async () => {
    await addLike('r:gone', 5);
    await addLike('r:kept', 50);
    copies.set(KEY, { version: 1, data: remoteDoc({ likes: { 'r:gone': { deleted: true, at: 9 }, 'r:kept': { deleted: true, at: 8 } } }) });
    await L.syncLibrary();
    expect(await likeKeys()).toEqual(['r:kept']);
    expect(await tombstones()).toEqual([{ kind: 'like', id: 'r:gone', at: 9 }]);
    expect(server()!.likes['r:kept']).toEqual({ at: 50, track: track('r:kept') });
    expect(server()!.likes['r:gone']).toEqual({ deleted: true, at: 9 });
  });

  test('a deletion made here travels to the server as a tombstone, for songs and playlists', async () => {
    const db = await getDb();
    await db.runAsync("INSERT INTO sync_tombstones (kind, id, at) VALUES ('like', 'r:1', 30), ('playlist', 'old', 40)");
    copies.set(KEY, { version: 1, data: remoteDoc({ likes: { 'r:1': { at: 10, track: track('r:1') } }, playlists: { old: pl(20, [track('r:1')]) } }) });
    await L.syncLibrary();
    expect(await likeKeys()).toEqual([]);
    expect(server()!.likes['r:1']).toEqual({ deleted: true, at: 30 });
    expect(server()!.playlists.old).toEqual({ deleted: true, updatedAt: 40 });
    expect(await playlistTracks('old')).toEqual([]);
  });

  test('a playlist deleted on the server is dropped here with its tracks', async () => {
    await addPlaylist('p', 10, ['r:1', 'r:2']);
    copies.set(KEY, { version: 1, data: remoteDoc({ playlists: { p: { deleted: true, updatedAt: 99 } } }) });
    await L.syncLibrary();
    expect((await (await getDb()).getAllAsync('SELECT id FROM playlists')).length).toBe(0);
    expect(await playlistTracks('p')).toEqual([]);
    expect(await tombstones()).toEqual([{ kind: 'playlist', id: 'p', at: 99 }]);
  });

  test('another device pushing in between (409) is merged in and the push retried, so neither side loses a song', async () => {
    await addLike('r:mine', 10);
    copies.set(KEY, { version: 1, data: remoteDoc({}) });
    afterGet = () => copies.set(KEY, { version: 2, data: remoteDoc({ likes: { 'r:other': { at: 20, track: track('r:other') } } }) });
    await L.syncLibrary();
    expect(L.librarySyncStore.getState().status).toBe('ok');
    expect(calls.map((c) => c.method)).toEqual(['GET', 'PUT', 'PUT']);
    expect(await likeKeys()).toEqual(['r:mine', 'r:other']);
    expect(Object.keys(server()!.likes).sort()).toEqual(['r:mine', 'r:other']);
  });

  test('a server that keeps answering 409 ends in an error that retries later, and the device library is untouched', async () => {
    await addLike('r:mine', 10);
    copies.set(KEY, { version: 1, data: remoteDoc({}) });
    const real = globalThis.fetch;
    let puts = 0;
    globalThis.fetch = (async (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => {
      if (init.method === 'PUT') {
        puts++;
        return new Response(JSON.stringify({ version: 1 + puts, data: remoteDoc({}) }), { status: 409 });
      }
      return real(url, init as never);
    }) as unknown as typeof fetch;
    try {
      await L.syncLibrary();
    } finally {
      globalThis.fetch = real;
    }
    expect(L.librarySyncStore.getState()).toMatchObject({ status: 'error', error: 'Library keeps changing on the server; will retry' });
    expect(puts).toBe(4);
    expect(await likeKeys()).toEqual(['r:mine']);
  });
});

// --- Copies this version can't read ------------------------------------------------------------------------

describe('a server copy this version cannot read is never overwritten', () => {
  test('a newer app’s format', async () => {
    await addLike('r:1', 10);
    const newer = { version: 7, data: { v: 2, playlists: {}, likes: {}, extra: true } };
    copies.set(KEY, newer);
    await L.syncLibrary();
    expect(L.librarySyncStore.getState()).toMatchObject({ status: 'error', error: expect.stringContaining('newer Blednify') });
    expect(calls.map((c) => c.method)).toEqual(['GET']);
    expect(copies.get(KEY)).toBe(newer);
    expect(await likeKeys()).toEqual(['r:1']);
  });

  test('a damaged document', async () => {
    await addLike('r:1', 10);
    const damaged = { version: 2, data: { v: 1, playlists: 'oops' } };
    copies.set(KEY, damaged);
    await L.syncLibrary();
    expect(L.librarySyncStore.getState()).toMatchObject({ status: 'error', error: expect.stringContaining('damaged') });
    expect(calls.map((c) => c.method)).toEqual(['GET']);
    expect(copies.get(KEY)).toBe(damaged);
  });
});

// --- Restoring on another phone ----------------------------------------------------------------------------

describe('switching to another library (restore)', () => {
  test('a typo is refused before anything is switched', async () => {
    const r = await L.switchLibraryKey('not a key');
    expect(r).toMatchObject({ status: 'failed', switched: false });
    expect(L.librarySyncStore.getState().key).toBe(KEY);
    expect(calls).toEqual([]);
  });

  test('a key the server does not know is "empty" and switches nothing, unless allowed', async () => {
    await addLike('r:1', 10);
    expect(await L.switchLibraryKey(OTHER)).toEqual({ status: 'empty' });
    expect(L.librarySyncStore.getState().key).toBe(KEY);
    expect(store.get('sync.libraryKey')).toBe(KEY);
    expect(copies.size).toBe(0);

    const r = await L.switchLibraryKey(OTHER, { allowEmpty: true });
    expect(r).toMatchObject({ status: 'restored', previousKey: KEY });
    expect(L.librarySyncStore.getState().key).toBe(OTHER);
    expect(copies.get(OTHER)).toBeDefined();
  });

  test('the old library is merged into the new one, not dropped, and the old key is kept as the previous key', async () => {
    await addLike('r:here', 10);
    await addPlaylist('local', 10, ['r:here']);
    copies.set(OTHER, { version: 5, data: remoteDoc({ likes: { 'r:there': { at: 3, track: track('r:there') } }, playlists: { there: pl(3, [track('r:there')]) } }) });
    const r = await L.switchLibraryKey(OTHER.toLowerCase());
    expect(r).toEqual({ status: 'restored', previousKey: KEY, counts: { playlists: 2, likes: 2 } });
    expect(store.get('sync.libraryKey')).toBe(OTHER);
    expect(store.get('sync.previousLibraryKey')).toBe(KEY);
    expect(store.has('sync.lastSyncedAt')).toBe(true);
    expect(await likeKeys()).toEqual(['r:here', 'r:there']);
    expect(Object.keys(server(OTHER)!.playlists).sort()).toEqual(['local', 'there']);
  });

  test('an unreadable copy under the new key is refused and the device stays on its library', async () => {
    copies.set(OTHER, { version: 1, data: { v: 9 } });
    const r = await L.switchLibraryKey(OTHER);
    expect(r).toMatchObject({ status: 'failed', switched: false, error: expect.stringContaining('newer Blednify') });
    expect(L.librarySyncStore.getState().key).toBe(KEY);
    expect(store.get('sync.libraryKey')).toBe(KEY);
  });

  test('an unreachable server does not switch anything either', async () => {
    const real = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new TypeError('Network request failed');
    }) as unknown as typeof fetch;
    try {
      const r = await L.switchLibraryKey(OTHER);
      expect(r).toMatchObject({ status: 'failed', switched: false });
    } finally {
      globalThis.fetch = real;
    }
    expect(L.librarySyncStore.getState().key).toBe(KEY);
  });

  test('without a Blednify server there is nothing to restore from', async () => {
    serverBase = '';
    expect(await L.switchLibraryKey(OTHER)).toMatchObject({ status: 'failed', switched: false, error: 'Connect to your server first' });
    serverBase = BASE;
    subsonic = { user: 'u' };
    expect(await L.switchLibraryKey(OTHER)).toMatchObject({ status: 'failed', switched: false, error: 'Backups need a Blednify server' });
    expect(calls).toEqual([]);
  });
});
