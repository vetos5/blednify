// After a server switch the app still holds the old server's songs in recents and likes. They are hidden when read
// (core/library.ts onSavedServer) and never deleted, so switching back shows them again; songs that play from the phone
// stay. Real SQLite behind expo-sqlite's method names, real migrations.
import { beforeEach, describe, expect, mock, test } from 'bun:test';

import type { AppTrack } from '../../src/core/types';
import { sharedDb } from './sqlite-adapter';

mock.module('expo-sqlite', () => ({ openDatabaseAsync: async () => sharedDb }));
mock.module('expo-crypto', () => ({
  randomUUID: () => '00000000-0000-4000-8000-000000000000',
  getRandomBytes: (n: number) => crypto.getRandomValues(new Uint8Array(n)),
}));

const BASE = 'https://music.example.com';
let kind: 'blednify' | 'subsonic' | 'jellyfin' = 'blednify';
const downloads = new Map<string, unknown>();
mock.module('../../src/core/settings', () => ({
  getServerBase: () => BASE,
  getSubsonic: () => (kind === 'subsonic' ? { user: 'demo', t: 'hash', s: 'salt' } : null),
  getJellyfin: () => null,
  isBlednifyServer: () => kind === 'blednify',
  remoteUserOf: () => '',
  getJellyfinDeviceId: () => 'test-device',
  useServerBase: () => BASE,
  normalizeServerUrl: (u: string) => u,
  settingsStore: { getState: () => ({ serverUrl: BASE, accessToken: '', serverKind: kind }), subscribe: () => () => {} },
  kv: { getString: () => undefined, getNumber: () => undefined, set: () => {}, remove: () => {} },
}));
mock.module('../../src/core/lib-index', () => ({
  libIndex: { getState: () => ({ ready: true, liked: new Set(), downloads }), setState: () => {}, subscribe: () => () => {} },
  loadLibIndex: async () => {},
  loadLibIndexAgain: async () => {},
  setLiked: () => {},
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
const { fetchLikes, fetchRecents, onSavedServer } = await import('../../src/core/library');
const { serializeTrack } = await import('../../src/core/tracks');

const BLEDNIFY_ID = '0123456789abcdef';
const JELLYFIN_ID = 'f'.repeat(32);
const NAVIDROME_ID = 'Xk3vQ9mZpL2nR8tY5wB7cD';
const base = { origin: 'remote', artist: 'Artist', album: 'Album', albumId: 'al', artistId: 'ar', durationMs: 200_000, trackNumber: null, discNumber: null, year: null, genre: null, mimeType: 'audio/mpeg', sizeBytes: 1, artworkUri: null, streamUri: '', localUri: null, addedAt: '2026-01-01' } as const;
const song = (id: string): AppTrack => ({ ...base, key: `r:${id}`, id, title: id });
const SONGS = { blednify: song(BLEDNIFY_ID), subsonic: song(NAVIDROME_ID), jellyfin: song(JELLYFIN_ID) };
const onPhone: AppTrack = { ...base, origin: 'local', key: 'l:abc', id: 'abc', title: 'On the phone', streamUri: 'file:///music/abc.mp3', localUri: 'file:///music/abc.mp3' };

async function seed() {
  const db = await getDb();
  await db.runAsync('DELETE FROM recents');
  await db.runAsync('DELETE FROM likes');
  // Newest first: a Jellyfin song, a Navidrome song, a Blednify song, a phone file, then older ones of each.
  const order = [SONGS.jellyfin, SONGS.subsonic, SONGS.blednify, onPhone, song('1'.repeat(32)), song('2'.repeat(16))];
  for (const [i, t] of order.entries()) {
    await db.runAsync('INSERT INTO recents (key, track, played_at) VALUES (?, ?, ?)', t.key, serializeTrack(t), 1000 - i);
    await db.runAsync('INSERT INTO likes (key, track, liked_at) VALUES (?, ?, ?)', t.key, serializeTrack(t), 1000 - i);
  }
}
const ids = (ts: AppTrack[]) => ts.map((t) => t.id);

beforeEach(async () => {
  kind = 'blednify';
  downloads.clear();
  await seed();
});

describe('rows of the server used before the last switch', () => {
  test('recents and likes show only what the saved server could have made, plus songs on the phone', async () => {
    kind = 'subsonic';
    expect(ids(await fetchRecents(50))).toEqual([NAVIDROME_ID, 'abc']);
    expect(ids(await fetchLikes())).toEqual([NAVIDROME_ID, 'abc']);
    kind = 'jellyfin';
    expect(ids(await fetchRecents(50))).toEqual([JELLYFIN_ID, 'abc', '1'.repeat(32)]);
    kind = 'blednify';
    expect(ids(await fetchLikes())).toEqual([BLEDNIFY_ID, 'abc', '2'.repeat(16)]);
  });

  test('nothing is deleted: switching back shows the rows again', async () => {
    kind = 'subsonic';
    await fetchRecents(50);
    await fetchLikes();
    const db = await getDb();
    expect((await db.getAllAsync('SELECT key FROM recents')).length).toBe(6);
    expect((await db.getAllAsync('SELECT key FROM likes')).length).toBe(6);
    kind = 'jellyfin';
    expect(ids(await fetchRecents(50))).toContain(JELLYFIN_ID);
  });

  test('the limit counts what is shown, not what is hidden', async () => {
    kind = 'blednify';
    expect(ids(await fetchRecents(2))).toEqual([BLEDNIFY_ID, 'abc']); // the two newer rows are other servers'
  });

  test('a finished download of the old server\'s song still plays offline, so it stays', async () => {
    kind = 'subsonic';
    downloads.set(`r:${JELLYFIN_ID}`, { file: 'music/x.mp3', art: null });
    expect(ids(await fetchRecents(50))).toEqual([JELLYFIN_ID, NAVIDROME_ID, 'abc']);
  });

  test('the same filter serves the car\'s playlist lists', () => {
    kind = 'jellyfin';
    expect(ids(onSavedServer([SONGS.blednify, SONGS.jellyfin, SONGS.subsonic, onPhone]))).toEqual([JELLYFIN_ID, 'abc']);
  });
});
