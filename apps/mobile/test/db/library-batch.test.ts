// Batch library writes behind "select several songs" (core/library.ts): liking many songs in one write, and removing
// songs from several playlist positions at once and putting them back (the Undo). Real SQLite, real migrations.
import { beforeEach, describe, expect, mock, test } from 'bun:test';

import type { AppTrack } from '../../src/core/types';
import { sharedDb } from './sqlite-adapter';

mock.module('expo-sqlite', () => ({ openDatabaseAsync: async () => sharedDb }));
mock.module('expo-crypto', () => ({
  randomUUID: () => '00000000-0000-4000-8000-000000000000',
  getRandomBytes: (n: number) => crypto.getRandomValues(new Uint8Array(n)),
}));

const store = new Map<string, string | number>();
mock.module('../../src/core/settings', () => ({
  getServerBase: () => 'https://batch.example.com',
  getSubsonic: () => null,
  getJellyfin: () => null,
  isBlednifyServer: () => true,
  remoteUserOf: () => '',
  getJellyfinDeviceId: () => 'test-device',
  useServerBase: () => 'https://batch.example.com',
  normalizeServerUrl: (u: string) => u,
  settingsStore: { getState: () => ({ serverUrl: 'https://batch.example.com', accessToken: 'tok' }), subscribe: () => () => {} },
  kv: {
    getString: (k: string) => (typeof store.get(k) === 'string' ? (store.get(k) as string) : undefined),
    getNumber: (k: string) => (typeof store.get(k) === 'number' ? (store.get(k) as number) : undefined),
    set: (k: string, v: string | number) => void store.set(k, v),
    remove: (k: string) => void store.delete(k),
  },
}));
// A small working index: the real one lives in a zustand store.
const index = { ready: true, liked: new Set<string>(), downloads: new Map() };
mock.module('../../src/core/lib-index', () => ({
  libIndex: {
    getState: () => index,
    setState: (patch: Partial<typeof index>) => void Object.assign(index, patch),
    subscribe: () => () => {},
  },
  loadLibIndex: async () => {},
  loadLibIndexAgain: async () => {},
  setLiked: () => {},
  setDownload: () => {},
  setDownloads: () => {},
}));

const { getDb } = await import('../../src/core/db');
const L = await import('../../src/core/library');

const song = (n: number): AppTrack =>
  ({
    key: `r:s${n}`,
    id: `s${n}`,
    origin: 'remote',
    title: `Song ${n}`,
    artist: 'Artist',
    album: 'Album',
    albumId: 'al1',
    artistId: 'ar1',
    durationMs: 1000,
    trackNumber: n,
    discNumber: null,
    year: null,
    genre: null,
    mimeType: 'audio/mpeg',
    sizeBytes: 1,
    artworkUri: null,
    streamUri: `https://batch.example.com/s${n}`,
    localUri: null,
    addedAt: '',
  }) as AppTrack;

async function likedKeys(): Promise<string[]> {
  const db = await getDb();
  return (await db.getAllAsync<{ key: string }>('SELECT key FROM likes ORDER BY key')).map((r) => r.key);
}
async function playlistKeys(id: string): Promise<string[]> {
  const db = await getDb();
  return (await db.getAllAsync<{ key: string }>('SELECT key FROM playlist_tracks WHERE playlist_id = ? ORDER BY position', id)).map((r) => r.key);
}
async function positions(id: string): Promise<number[]> {
  const db = await getDb();
  return (await db.getAllAsync<{ position: number }>('SELECT position FROM playlist_tracks WHERE playlist_id = ? ORDER BY position', id)).map((r) => r.position);
}

beforeEach(async () => {
  const db = await getDb();
  await db.runAsync('DELETE FROM likes');
  await db.runAsync('DELETE FROM playlist_tracks');
  await db.runAsync('DELETE FROM playlists');
  await db.runAsync('DELETE FROM sync_tombstones');
  index.liked = new Set();
});

describe('setTracksLiked', () => {
  test('likes several songs at once, in the index and in the database', async () => {
    await L.setTracksLiked([song(1), song(2), song(3)], true);
    expect(await likedKeys()).toEqual(['r:s1', 'r:s2', 'r:s3']);
    expect([...index.liked].sort()).toEqual(['r:s1', 'r:s2', 'r:s3']);
  });

  test('songs already in the wanted state are left alone, and a song listed twice is written once', async () => {
    await L.setTracksLiked([song(1)], true);
    await L.setTracksLiked([song(1), song(2), song(2)], true);
    expect(await likedKeys()).toEqual(['r:s1', 'r:s2']);
  });

  test('unliking removes them and records a tombstone so a sync does not bring them back', async () => {
    await L.setTracksLiked([song(1), song(2)], true);
    await L.setTracksLiked([song(1), song(2)], false);
    expect(await likedKeys()).toEqual([]);
    expect([...index.liked]).toEqual([]);
    const db = await getDb();
    const rows = await db.getAllAsync<{ id: string }>("SELECT id FROM sync_tombstones WHERE kind = 'like' ORDER BY id");
    expect(rows.map((r) => r.id)).toEqual(['r:s1', 'r:s2']);
  });

  test('liking again clears the tombstone', async () => {
    await L.setTracksLiked([song(1)], true);
    await L.setTracksLiked([song(1)], false);
    await L.setTracksLiked([song(1)], true);
    const db = await getDb();
    expect(await db.getAllAsync("SELECT id FROM sync_tombstones WHERE kind = 'like'")).toEqual([]);
  });
});

describe('removing and restoring several playlist positions', () => {
  async function playlistOf(...nums: number[]): Promise<string> {
    const id = await L.createPlaylist('Mix');
    // Straight inserts: the test adapter has no prepared statements (which addToPlaylist uses).
    const db = await getDb();
    for (const [position, n] of nums.entries()) {
      await db.runAsync('INSERT INTO playlist_tracks (playlist_id, position, key, track) VALUES (?, ?, ?, ?)', id, position, song(n).key, JSON.stringify(song(n)));
    }
    return id;
  }

  test('removes the songs at the given positions and closes every gap', async () => {
    const id = await playlistOf(1, 2, 3, 4, 5, 6);
    await L.removeManyFromPlaylist(id, [1, 3, 4]);
    expect(await playlistKeys(id)).toEqual(['r:s1', 'r:s3', 'r:s6']);
    expect(await positions(id)).toEqual([0, 1, 2]);
  });

  test('the order of the given positions does not matter, and a repeated one counts once', async () => {
    const id = await playlistOf(1, 2, 3, 4);
    await L.removeManyFromPlaylist(id, [2, 0, 2]);
    expect(await playlistKeys(id)).toEqual(['r:s2', 'r:s4']);
  });

  test('a song held twice is removed from each position it was asked at', async () => {
    const id = await playlistOf(1, 2, 1, 3);
    await L.removeManyFromPlaylist(id, [0, 2]);
    expect(await playlistKeys(id)).toEqual(['r:s2', 'r:s3']);
  });

  test('putting them back (Undo) restores the original order', async () => {
    const id = await playlistOf(1, 2, 3, 4, 5, 6);
    const removed = [1, 3, 4].map((index) => ({ index, track: song(index + 1) }));
    await L.removeManyFromPlaylist(id, [1, 3, 4]);
    await L.insertManyIntoPlaylist(id, removed);
    expect(await playlistKeys(id)).toEqual(['r:s1', 'r:s2', 'r:s3', 'r:s4', 'r:s5', 'r:s6']);
    expect(await positions(id)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  test('Undo after the playlist changed in the meantime clamps to the end instead of failing', async () => {
    const id = await playlistOf(1, 2, 3);
    await L.removeManyFromPlaylist(id, [1, 2]);
    await L.removeManyFromPlaylist(id, [0]);
    await L.insertManyIntoPlaylist(id, [{ index: 1, track: song(2) }, { index: 2, track: song(3) }]);
    expect(await playlistKeys(id)).toEqual(['r:s2', 'r:s3']);
  });

  test('the single-song removal and insertion still work', async () => {
    const id = await playlistOf(1, 2, 3);
    await L.removeFromPlaylist(id, 1);
    expect(await playlistKeys(id)).toEqual(['r:s1', 'r:s3']);
    await L.insertIntoPlaylist(id, 1, song(2));
    expect(await playlistKeys(id)).toEqual(['r:s1', 'r:s2', 'r:s3']);
  });
});

test('composer backfill skips network files and retries only unreadable phone files', async () => {
  const db = await getDb();
  const files = ['local/one', 'local/two', 'local/missing', 'network:{}'];
  try {
    for (const file of files) {
      await db.runAsync(`INSERT INTO local_tracks (id, title, artist, album, album_id, artist_id, mime_type, size_bytes, file, fingerprint, added_at)
        VALUES (?, 'Song', 'Artist', 'Album', 'al', 'ar', 'audio/mpeg', 1, ?, ?, '2026-12-26')`, file, file, file);
    }
    const read = mock(async (file: string) => {
      if (file === 'local/missing') throw new Error('gone');
      return file === 'local/one' ? 'A; B' : undefined;
    });
    await L.backfillComposers(read);
    expect(read).toHaveBeenCalledTimes(3);
    expect((await L.fetchLocalTracksByIds(['local/one']))[0].composer).toBe('A; B');
    read.mockClear();
    await L.backfillComposers(read);
    expect(read.mock.calls).toEqual([['local/missing']]);
  } finally {
    for (const file of files) await db.runAsync('DELETE FROM local_tracks WHERE id = ?', file);
  }
});
