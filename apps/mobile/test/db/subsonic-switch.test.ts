// Two Subsonic servers (Navidrome and Codetta, or one server under two usernames) make ids of the same shape, so after a
// switch the app can't tell whose a saved song is by its id. Saved rows carry the stamp of the login they were saved under
// (core/server-identity.ts); reads hide the other logins' rows and never delete them, so switching back shows them again.
// Rows from before the stamp existed are taken to be the saved login's (library.ts claimUnstampedRows).
import { beforeEach, describe, expect, mock, test } from 'bun:test';

import type { AppTrack } from '../../src/core/types';
import { sharedDb } from './sqlite-adapter';

mock.module('expo-sqlite', () => ({ openDatabaseAsync: async () => sharedDb }));
mock.module('expo-crypto', () => ({
  randomUUID: () => '00000000-0000-4000-8000-000000000000',
  getRandomBytes: (n: number) => crypto.getRandomValues(new Uint8Array(n)),
}));

type Login = { kind: 'blednify' | 'subsonic' | 'jellyfin'; base: string; user: string };
const NAVIDROME: Login = { kind: 'subsonic', base: 'https://nav.example.com', user: 'demo' };
const NAVIDROME_ALICE: Login = { kind: 'subsonic', base: 'https://nav.example.com', user: 'alice' };
const CODETTA: Login = { kind: 'subsonic', base: 'https://codetta.example.com', user: 'demo' };
const BLEDNIFY: Login = { kind: 'blednify', base: 'https://music.example.com', user: '' };
const JELLYFIN: Login = { kind: 'jellyfin', base: 'https://jf.example.com', user: 'demo' };
let login: Login = BLEDNIFY;
const store = new Map<string, string>();
const downloads = new Map<string, unknown>();
const liked = new Set<string>(); // what the app's in-memory like index says (toggleLike reads it)
mock.module('../../src/core/settings', () => ({
  getServerBase: () => login.base,
  getSubsonic: () => (login.kind === 'subsonic' ? { user: login.user, t: 'hash', s: 'salt' } : null),
  getJellyfin: () => null,
  isBlednifyServer: () => login.kind === 'blednify',
  remoteUserOf: () => '',
  getJellyfinDeviceId: () => 'test-device',
  useServerBase: () => login.base,
  normalizeServerUrl: (u: string) => u,
  settingsStore: { getState: () => ({ serverUrl: login.base, accessToken: '', serverKind: login.kind }), subscribe: () => () => {} },
  kv: {
    getString: (k: string) => store.get(k),
    getNumber: () => undefined,
    set: (k: string, v: string) => void store.set(k, v),
    remove: (k: string) => void store.delete(k),
  },
}));
mock.module('../../src/core/lib-index', () => ({
  libIndex: { getState: () => ({ ready: true, liked, downloads }), setState: () => {}, subscribe: () => () => {} },
  loadLibIndex: async () => {},
  loadLibIndexAgain: async () => {},
  setLiked: (key: string, on: boolean) => void (on ? liked.add(key) : liked.delete(key)),
  setDownload: (key: string, entry: unknown) => void (entry ? downloads.set(key, entry) : downloads.delete(key)),
  setDownloads: (updates: Iterable<readonly [string, unknown]>) => {
    for (const [k, e] of updates) e ? downloads.set(k, e) : downloads.delete(k);
  },
}));
mock.module('../../src/core/paths', () => ({
  absUri: (rel: string | null) => (rel ? `file:///docs/${rel}` : null),
  relUri: (abs: string | null) => (abs ? abs.replace('file:///docs/', '') : null),
  deleteQuietly: () => {},
  DIRS: {},
  docUri: () => '',
  ensureDir: () => {},
  fileAt: () => ({}),
}));

const { getDb } = await import('../../src/core/db');
const { applyServerLikes, claimUnstampedRows, fetchLikes, fetchRemoteLikeTimes, fetchUnlikedIds, fetchPlaylist, fetchRecents, onSavedServer, recordRecent, toggleLike, createPlaylist } = await import('../../src/core/library');
const { serializeTrack } = await import('../../src/core/tracks');
const { recentAlbums } = await import('../../src/core/auto-tree');
const { currentSubsonicIdentity } = await import('../../src/core/server-identity');

const base = { origin: 'remote', artist: 'Artist', album: 'Album', albumId: 'al', artistId: 'ar', durationMs: 200_000, trackNumber: null, discNumber: null, year: null, genre: null, mimeType: 'audio/mpeg', sizeBytes: 1, artworkUri: null, streamUri: '', localUri: null, addedAt: '2026-01-01' } as const;
const song = (id: string): AppTrack => ({ ...base, key: `r:${id}`, id, title: id });
// Navidrome's 22-character ids and Codetta's `s-…` ids: both are Subsonic-shaped, so only the stamp tells them apart.
const NAV_A = 'Xk3vQ9mZpL2nR8tY5wB7cD';
const NAV_B = 'Yk3vQ9mZpL2nR8tY5wB7cE';
const COD_A = 's-QWxsb3dfdGhlX3NvbmdfYQ';
const COD_B = 's-QWxsb3dfdGhlX3NvbmdfYg';
const BLED = '0123456789abcdef';
const JF = 'f'.repeat(32);
const onPhone: AppTrack = { ...base, origin: 'local', key: 'l:abc', id: 'abc', title: 'On the phone', streamUri: 'file:///music/abc.mp3', localUri: 'file:///music/abc.mp3' };
const ids = (ts: AppTrack[]) => ts.map((t) => t.id);

/** Saves what the app would save while `as` is the saved server: a play and a like for each song. */
async function playAndLike(as: Login, ...songs: AppTrack[]) {
  login = as;
  for (const t of songs) {
    await recordRecent(t);
    await toggleLike(t);
  }
}
async function clear() {
  const db = await getDb();
  for (const t of ['recents', 'likes', 'playlist_tracks', 'playlists', 'sync_tombstones']) await db.runAsync(`DELETE FROM ${t}`);
}
const count = async (table: string) => (await (await getDb()).getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))!.n;

beforeEach(async () => {
  login = BLEDNIFY;
  store.clear();
  downloads.clear();
  liked.clear();
  await clear();
});

describe('Navidrome, then Codetta, then Navidrome again', () => {
  test('Home, Liked and the car show only the saved server\'s songs', async () => {
    await playAndLike(NAVIDROME, song(NAV_A), song(NAV_B));
    await playAndLike(CODETTA, song(COD_A), song(COD_B)); // Codetta's ids are Subsonic-shaped too: only the stamp tells the servers apart
    login = CODETTA;
    expect(ids(await fetchRecents(50)).sort()).toEqual([COD_A, COD_B].sort());
    login = NAVIDROME;
    expect(ids(await fetchRecents(50)).sort()).toEqual([NAV_A, NAV_B].sort());
  });

  test('Navidrome\'s rows do not pass for Codetta\'s, though their ids are Subsonic-shaped', async () => {
    await playAndLike(NAVIDROME, song(NAV_A), song(NAV_B));
    login = CODETTA;
    expect(ids(await fetchRecents(50))).toEqual([]);
    expect(ids(await fetchLikes())).toEqual([]);
  });

  test('nothing is deleted: switching back restores the rows', async () => {
    await playAndLike(NAVIDROME, song(NAV_A), song(NAV_B));
    login = CODETTA;
    await fetchRecents(50);
    await fetchLikes();
    expect(await count('recents')).toBe(2);
    expect(await count('likes')).toBe(2);
    await playAndLike(CODETTA, song(COD_A));
    login = NAVIDROME;
    expect(ids(await fetchLikes()).sort()).toEqual([NAV_A, NAV_B].sort());
    login = CODETTA;
    expect(ids(await fetchLikes())).toEqual([COD_A]);
  });

  test('a playlist keeps both servers\' songs; the car\'s list of it shows only the saved server\'s', async () => {
    login = NAVIDROME;
    const pl = await createPlaylist('Mixed');
    const db = await getDb();
    const add = async (position: number, t: AppTrack) =>
      db.runAsync('INSERT INTO playlist_tracks (playlist_id, position, key, track) VALUES (?, ?, ?, ?)', pl, position, t.key, serializeTrack(t));
    await add(0, song(NAV_A));
    login = CODETTA;
    await add(1, song(COD_A));
    await add(2, onPhone);
    expect(ids(onSavedServer((await fetchPlaylist(pl)).tracks))).toEqual([COD_A, 'abc']);
    login = NAVIDROME;
    expect(ids(onSavedServer((await fetchPlaylist(pl)).tracks))).toEqual([NAV_A, 'abc']);
    expect((await fetchPlaylist(pl)).tracks.length).toBe(3);
  });

  test('a downloaded song of the other server stays on Home (it plays offline), but its album is no car tile', async () => {
    await playAndLike(NAVIDROME, { ...song(NAV_A), albumId: 'al-nav' });
    login = CODETTA;
    downloads.set(`r:${NAV_A}`, { file: 'music/x.mp3', art: null });
    const recents = await fetchRecents(50);
    expect(ids(recents)).toEqual([NAV_A]);
    expect(recentAlbums(recents, 10, 'subsonic', currentSubsonicIdentity())).toEqual([]);
    login = NAVIDROME;
    expect(recentAlbums(await fetchRecents(50), 10, 'subsonic', currentSubsonicIdentity()).map((a) => a.id)).toEqual(['al-nav']);
  });

  test('via Blednify in between (the r11 filter by kind still holds)', async () => {
    await playAndLike(NAVIDROME, song(NAV_A));
    await playAndLike(BLEDNIFY, song(BLED));
    await playAndLike(JELLYFIN, song(JF));
    await playAndLike(CODETTA, song(COD_A));
    login = BLEDNIFY;
    expect(ids(await fetchRecents(50))).toEqual([BLED]);
    login = JELLYFIN;
    expect(ids(await fetchRecents(50))).toEqual([JF]);
    login = CODETTA;
    expect(ids(await fetchRecents(50))).toEqual([COD_A]);
    login = NAVIDROME;
    expect(ids(await fetchRecents(50))).toEqual([NAV_A]);
  });
});

describe('the same server under two usernames', () => {
  test('each login sees its own plays and likes, the other\'s come back on switching', async () => {
    await playAndLike(NAVIDROME, song(NAV_A));
    await playAndLike(NAVIDROME_ALICE, song(NAV_B));
    login = NAVIDROME;
    expect(ids(await fetchLikes())).toEqual([NAV_A]);
    expect(ids(await fetchRecents(50))).toEqual([NAV_A]);
    login = NAVIDROME_ALICE;
    expect(ids(await fetchLikes())).toEqual([NAV_B]);
    login = NAVIDROME;
    expect(ids(await fetchLikes())).toEqual([NAV_A]);
    expect(await count('likes')).toBe(2);
  });

  test('a song both logins played is one row (the id is the key): it follows the login that played it last', async () => {
    await playAndLike(NAVIDROME, song(NAV_A));
    await recordRecent(song(NAV_A)); // same login again: still its own
    login = NAVIDROME_ALICE;
    await recordRecent(song(NAV_A));
    expect(ids(await fetchRecents(50))).toEqual([NAV_A]);
    login = NAVIDROME;
    expect(ids(await fetchRecents(50))).toEqual([]);
    expect(await count('recents')).toBe(1);
  });

  test('the same login after a re-login (new token, address with a slash) is still the same server', async () => {
    await playAndLike(NAVIDROME, song(NAV_A));
    login = { ...NAVIDROME, base: 'https://Nav.Example.com/' };
    expect(ids(await fetchLikes())).toEqual([NAV_A]);
  });
});

describe('rows saved before servers were stamped', () => {
  /** Rows as the old app wrote them: no stamp. */
  async function seedOld(...songs: AppTrack[]) {
    const db = await getDb();
    for (const [i, t] of songs.entries()) {
      const json = serializeTrack(t);
      expect(json).not.toContain('"srv"');
      await db.runAsync('INSERT INTO recents (key, track, played_at) VALUES (?, ?, ?)', t.key, json, 1000 - i);
      await db.runAsync('INSERT INTO likes (key, track, liked_at) VALUES (?, ?, ?)', t.key, json, 1000 - i);
    }
  }

  test('they show on the saved server when their id fits, so nothing visible disappears on upgrade', async () => {
    login = BLEDNIFY; // written while no Subsonic login was saved: no stamp
    await seedOld(song(NAV_A), song(NAV_B), song(JF), onPhone);
    login = NAVIDROME;
    expect(ids(await fetchRecents(50))).toEqual([NAV_A, NAV_B, 'abc']);
    expect(await claimUnstampedRows()).toBe(4); // the two Subsonic-shaped songs, in recents and in likes
  });

  test('the claim stamps them with the saved login, so another Subsonic server no longer shows them, and switching back does', async () => {
    login = BLEDNIFY;
    await seedOld(song(NAV_A), song(NAV_B), song(JF));
    login = NAVIDROME;
    await claimUnstampedRows();
    login = CODETTA;
    await claimUnstampedRows();
    expect(ids(await fetchRecents(50))).toEqual([]);
    expect(ids(await fetchLikes())).toEqual([]);
    login = NAVIDROME;
    expect(ids(await fetchRecents(50))).toEqual([NAV_A, NAV_B]);
    login = JELLYFIN;
    expect(ids(await fetchLikes())).toEqual([JF]);
    expect(await count('recents')).toBe(3);
  });

  test('the claim counts rows in recents, likes and playlists, runs once per login, and keeps the ids and keys', async () => {
    login = BLEDNIFY;
    await seedOld(song(NAV_A));
    const db = await getDb();
    await db.runAsync('INSERT INTO playlists (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)', 'p1', 'P', '2026-01-01', '2026-01-01');
    await db.runAsync('INSERT INTO playlist_tracks (playlist_id, position, key, track) VALUES (?, ?, ?, ?)', 'p1', 0, `r:${NAV_A}`, serializeTrack(song(NAV_A)));
    login = NAVIDROME;
    expect(await claimUnstampedRows()).toBe(3);
    expect(await claimUnstampedRows()).toBe(0);
    const row = await db.getFirstAsync<{ track: string }>('SELECT track FROM playlist_tracks');
    expect(JSON.parse(row!.track)).toMatchObject({ id: NAV_A, key: `r:${NAV_A}`, srv: currentSubsonicIdentity() });
  });

  test('without a Subsonic login the claim does nothing', async () => {
    login = BLEDNIFY;
    await seedOld(song(NAV_A));
    expect(await claimUnstampedRows()).toBe(0);
  });
});

describe('what the star sync reads from the library', () => {
  test('only the saved login\'s likes are offered to its server (the other server\'s, though Subsonic-shaped, are not)', async () => {
    await playAndLike(NAVIDROME, song(NAV_A));
    await playAndLike(CODETTA, song(COD_A));
    login = CODETTA;
    expect([...(await fetchRemoteLikeTimes(currentSubsonicIdentity())).keys()]).toEqual([COD_A]);
    login = NAVIDROME;
    expect([...(await fetchRemoteLikeTimes(currentSubsonicIdentity())).keys()]).toEqual([NAV_A]);
  });

  test('a like with no stamp (saved before) counts as the server\'s; a stamped one never goes to Jellyfin', async () => {
    login = BLEDNIFY;
    const db = await getDb();
    await db.runAsync('INSERT INTO likes (key, track, liked_at) VALUES (?, ?, ?)', `r:${NAV_B}`, serializeTrack(song(NAV_B)), 5);
    await playAndLike(NAVIDROME, song(NAV_A));
    login = NAVIDROME;
    expect([...(await fetchRemoteLikeTimes(currentSubsonicIdentity())).keys()].sort()).toEqual([NAV_A, NAV_B].sort());
    expect([...(await fetchRemoteLikeTimes(null)).keys()]).toEqual([NAV_B]);
  });

  test('a song liked from the server\'s star list is stamped with the login that answered', async () => {
    login = NAVIDROME;
    await applyServerLikes([{ track: { ...song(NAV_A), srv: currentSubsonicIdentity()! }, at: 7 }], []);
    login = CODETTA;
    expect(ids(await fetchLikes())).toEqual([]);
    login = NAVIDROME;
    expect(ids(await fetchLikes())).toEqual([NAV_A]);
  });

  test('only a real unlike is on record: a like that was just never there is not', async () => {
    await playAndLike(NAVIDROME, song(NAV_A), song(NAV_B));
    expect([...(await fetchUnlikedIds())]).toEqual([]);
    liked.add(`r:${NAV_A}`);
    await toggleLike(song(NAV_A)); // unlike
    liked.delete(`r:${NAV_A}`);
    expect([...(await fetchUnlikedIds())]).toEqual([NAV_A]);
    await toggleLike(song(NAV_A)); // like again: no longer an unlike
    expect([...(await fetchUnlikedIds())]).toEqual([]);
    await clear();
    expect([...(await fetchUnlikedIds())]).toEqual([]);
  });
});
