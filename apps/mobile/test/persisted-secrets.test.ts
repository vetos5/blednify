// What the app writes to disk must not hold the Navidrome / Jellyfin login. Those servers take it in every stream and
// cover URL, and a saved copy of such a URL (a liked song in SQLite, a search result in MMKV, Android Auto's snapshot)
// would sit in the app's storage in plain text and outlive the sign-in that made it (README, docs/MOBILE_ARCH.md).
// A server song's URLs are rebuilt from its id on every read, so nothing saved needs them.
import { Database } from 'bun:sqlite';
import { beforeEach, describe, expect, mock, test } from 'bun:test';

import type { AppTrack } from '../src/core/types';

const BASE = 'https://music.example.com';
const JF = { user: 'demo', token: 'jf-secret-token', userId: 'a'.repeat(32), deviceId: 'dev-1' };
const SUB = { user: 'demo', t: 'sub-secret-hash', s: 'sub-salt' };
let jellyfin: typeof JF | null = null;
let subsonic: typeof SUB | null = null;
const disk = new Map<string, string>();

const installMocks = () =>
  mock.module('../src/core/settings', () => ({
    getServerBase: () => BASE,
    getSubsonic: () => subsonic,
    getJellyfin: () => jellyfin,
    isBlednifyServer: () => !subsonic && !jellyfin,
    remoteUserOf: () => '',
    getJellyfinDeviceId: () => 'test-device',
    useServerBase: () => BASE,
    normalizeServerUrl: (u: string) => u,
    settingsStore: { getState: () => ({ serverUrl: BASE, accessToken: '' }), subscribe: () => () => {} },
    kv: {
      getString: (k: string) => disk.get(k),
      set: (k: string, v: unknown) => void disk.set(k, String(v)),
      remove: (k: string) => void disk.delete(k),
    },
  }));
installMocks();
beforeEach(() => {
  installMocks();
  disk.clear();
  jellyfin = null;
  subsonic = null;
});

const SECRET = /ApiKey|api_key|jf-secret-token|sub-secret-hash|sub-salt|[?&]t=|[?&]s=|[?&]u=/;

const U = await import('../src/core/url-secrets');
const { CREDENTIAL_SCRUB_VERSION, MIGRATIONS, runMigrations } = await import('../src/core/migrations');

const apiTrack = (id: string) => ({
  id,
  title: `Song ${id}`,
  artist: 'Artist',
  album: 'Album',
  albumId: 'b'.repeat(32),
  artistId: 'ar1',
  durationMs: 200_000,
  trackNumber: 1,
  discNumber: 1,
  year: 2020,
  genre: null,
  mimeType: 'audio/flac',
  sizeBytes: 1000,
  bitrate: 900,
  hasArtwork: true,
  addedAt: '2026-01-01',
});

describe('URL credentials', () => {
  test('stripUrlSecrets takes the login out of Jellyfin and Subsonic URLs and leaves everything else alone', () => {
    expect(U.stripUrlSecrets(`${BASE}/Items/${'a'.repeat(32)}/Images/Primary?ApiKey=k&api_key=k`)).toBe(`${BASE}/Items/${'a'.repeat(32)}/Images/Primary`);
    expect(U.stripUrlSecrets(`${BASE}/Items/x/Images/Primary?ApiKey=k&api_key=k&maxWidth=256`)).toBe(`${BASE}/Items/x/Images/Primary?maxWidth=256`);
    expect(U.stripUrlSecrets(`${BASE}/rest/getCoverArt.view?id=al-1&u=demo&t=hash&s=salt&v=1.16.1&c=Blednify`)).toBe(`${BASE}/rest/getCoverArt.view?id=al-1&v=1.16.1&c=Blednify`);
    // Not Subsonic's endpoint: a `t` or `s` is only a login on /rest/.
    expect(U.stripUrlSecrets(`${BASE}/api/x?t=1&s=2`)).toBe(`${BASE}/api/x?t=1&s=2`);
    expect(U.stripUrlSecrets(`${BASE}/api/tracks/x/artwork`)).toBe(`${BASE}/api/tracks/x/artwork`);
    expect(U.stripUrlSecrets('file:///docs/art/x.jpg')).toBe('file:///docs/art/x.jpg');
  });

  test('urlSecretsOf is what stripUrlSecrets takes out, ready to append again', () => {
    expect(U.urlSecretsOf(`${BASE}/Items/x/Images/Primary?ApiKey=k&api_key=k&maxWidth=1`)).toBe('ApiKey=k&api_key=k');
    expect(U.urlSecretsOf(`${BASE}/rest/getCoverArt.view?id=1&u=demo&t=h&s=s&v=1`)).toBe('u=demo&t=h&s=s');
    expect(U.urlSecretsOf(`${BASE}/api/tracks/x/artwork`)).toBe('');
  });

  test('containsUrlSecret finds what an older version saved', () => {
    expect(U.containsUrlSecret(JSON.stringify({ artworkUri: `${BASE}/Items/x/Images/Primary?ApiKey=k` }))).toBe(true);
    expect(U.containsUrlSecret(JSON.stringify({ streamUri: `${BASE}/rest/stream.view?id=1&u=d&t=h&s=s` }))).toBe(true);
    expect(U.containsUrlSecret(JSON.stringify({ artworkUri: 'art', streamUri: '', title: 'The t=1 song' }))).toBe(false);
  });
});

describe('a saved server song', () => {
  async function tracksModule() {
    return await import('../src/core/tracks');
  }

  test.each([
    ['Jellyfin', () => (jellyfin = JF), 'c'.repeat(32)],
    ['Navidrome', () => (subsonic = SUB), 'Xk3vQ9mZpL2nR8tY5wB7cD'], // each server's own id shape: another's cover isn't asked for
  ])('a %s song is saved without its stream or cover URL, and comes back with fresh ones', async (_name, signIn, id) => {
    signIn();
    const T = await tracksModule();
    const song = T.resolveTrack(T.fromApiTrack(apiTrack(id), BASE));
    // The live copy has the login (it has to play) ...
    expect(song.streamUri).toMatch(SECRET);
    expect(song.artworkUri).toMatch(SECRET);
    // ... the saved one has none, in any field.
    const saved = T.serializeTrack(song);
    expect(saved).not.toMatch(SECRET);
    expect(JSON.parse(saved)).toMatchObject({ streamUri: '', artworkUri: U.REMOTE_ART_FLAG, origin: 'remote', title: song.title });
    // Reading it back rebuilds both with the current login.
    const back = T.parseTrack(saved)!;
    expect(back.streamUri).toBe(song.streamUri);
    expect(back.artworkUri).toBe(song.artworkUri);
  });

  test('a song without a cover stays without one; a Blednify song is rebuilt too', async () => {
    const T = await tracksModule();
    const none = T.fromApiTrack({ ...apiTrack('d'.repeat(32)), hasArtwork: false }, BASE);
    expect(JSON.parse(T.serializeTrack(none)).artworkUri).toBeNull();
    expect(T.parseTrack(T.serializeTrack(none))!.artworkUri).toBeNull();
    const plain = T.parseTrack(T.serializeTrack(T.fromApiTrack(apiTrack('e'.repeat(32)), BASE)))!;
    expect(plain.streamUri.startsWith(`${BASE}/api/tracks/${'e'.repeat(32)}/stream`)).toBe(true);
  });

  test('an on-device song keeps its real file URIs', async () => {
    const T = await tracksModule();
    const local = { ...T.fromApiTrack(apiTrack('f'), BASE), origin: 'local', key: 'l:f', streamUri: 'file:///docs/local/f.mp3', localUri: 'file:///docs/local/f.mp3', artworkUri: 'file:///docs/art/f.jpg' } as AppTrack;
    const json = JSON.parse(T.serializeTrack(local));
    expect(json).toMatchObject({ streamUri: 'local/f.mp3', localUri: 'local/f.mp3', artworkUri: 'art/f.jpg' });
  });
});

describe('recent searches', () => {
  async function history() {
    return await import('../src/core/search-history?persisted-secrets');
  }
  const album = (art: string) => ({ id: 'al-1', origin: 'remote' as const, title: 'Album', artist: 'Artist', artistId: 'ar1', year: 2020, trackCount: 3, durationMs: 1, artworkUri: art });

  test('a tapped Jellyfin song and album are stored without the token, and read back signed with the current one', async () => {
    jellyfin = JF;
    const T = await import('../src/core/tracks');
    const H = await history();
    const song = T.resolveTrack(T.fromApiTrack(apiTrack('c'.repeat(32)), BASE));
    H.pushSearchTrack(song);
    H.pushSearchAlbum(album(`${BASE}/Items/${'b'.repeat(32)}/Images/Primary?ApiKey=${JF.token}&api_key=${JF.token}`));
    expect(disk.get('searchHistory.v1')).toBeTruthy();
    expect(disk.get('searchHistory.v1')).not.toMatch(SECRET);
  });

  test('a tapped Navidrome album is stored without the login', async () => {
    subsonic = SUB;
    const H = await history();
    H.pushSearchAlbum(album(`${BASE}/rest/getCoverArt.view?id=al-1&u=demo&t=${SUB.t}&s=${SUB.s}&v=1.16.1&c=Blednify`));
    expect(disk.get('searchHistory.v1')).not.toMatch(SECRET);
    expect(disk.get('searchHistory.v1')).toContain('getCoverArt.view?id=al-1');
  });

  test('history an older version saved with a login is written back clean on the first read', async () => {
    jellyfin = JF;
    const old = [
      { kind: 'album', id: 'album:remote:al-1', album: album(`${BASE}/Items/${'b'.repeat(32)}/Images/Primary?ApiKey=${JF.token}&api_key=${JF.token}`) },
      { kind: 'query', id: 'query:love', query: 'love' },
    ];
    disk.set('searchHistory.v1', JSON.stringify(old));
    expect(disk.get('searchHistory.v1')).toMatch(SECRET);
    await import('../src/core/search-history?persisted-secrets-old');
    expect(disk.get('searchHistory.v1')).not.toMatch(SECRET);
    expect(JSON.parse(disk.get('searchHistory.v1')!)).toHaveLength(2);
  });
});

describe('the SQLite migration', () => {
  function openDb() {
    const sql = new Database(':memory:');
    return {
      sql,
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
  }

  test('rows saved before it lose their URLs; on-device rows and unreadable rows are left alone', async () => {
    const db = openDb();
    // Everything up to the migration before the scrub.
    await runMigrations(db, MIGRATIONS.slice(0, CREDENTIAL_SCRUB_VERSION - 1));
    const remote = (id: string, extra: object = {}) =>
      JSON.stringify({
        key: `r:${id}`, id, origin: 'remote', title: 'T',
        streamUri: `${BASE}/Audio/${id}/universal?ApiKey=${JF.token}&api_key=${JF.token}`,
        artworkUri: `${BASE}/Items/${id}/Images/Primary?ApiKey=${JF.token}`,
        localUri: null,
        ...extra,
      });
    const local = JSON.stringify({ key: 'l:a', id: 'a', origin: 'local', streamUri: 'local/a.mp3', localUri: 'local/a.mp3', artworkUri: 'art/a.jpg' });
    const noCover = remote('n', { artworkUri: null });
    db.sql.exec(`INSERT INTO likes (key, track, liked_at) VALUES ('r:1', '${remote('1')}', 1), ('l:a', '${local}', 2), ('r:bad', 'not json', 3), ('r:n', '${noCover}', 4)`);
    db.sql.exec(`INSERT INTO recents (key, track, played_at) VALUES ('r:1', '${remote('1')}', 1)`);
    db.sql.exec(`INSERT INTO playlists (id, name, created_at, updated_at) VALUES ('p', 'P', 'x', 'x')`);
    db.sql.exec(`INSERT INTO playlist_tracks (playlist_id, position, key, track) VALUES ('p', 0, 'r:1', '${remote('1')}')`);
    db.sql.exec(
      `INSERT INTO downloads (key, track, album_id, artist_id, file, size_bytes, completed_at) VALUES ('r:1', '${remote('1')}', 'al', 'ar', 'music/1.flac', 1, 1)`,
    );

    await runMigrations(db);

    for (const table of ['likes', 'recents', 'playlist_tracks', 'downloads']) {
      const rows = db.sql.query(`SELECT track FROM ${table}`).all() as { track: string }[];
      for (const r of rows) if (r.track !== 'not json') expect(r.track).not.toMatch(SECRET);
    }
    const one = JSON.parse((db.sql.query("SELECT track FROM likes WHERE key = 'r:1'").get() as { track: string }).track);
    expect(one).toMatchObject({ streamUri: '', artworkUri: 'art', title: 'T', id: '1' });
    expect(JSON.parse((db.sql.query("SELECT track FROM likes WHERE key = 'r:n'").get() as { track: string }).track).artworkUri).toBeNull();
    expect((db.sql.query("SELECT track FROM likes WHERE key = 'l:a'").get() as { track: string }).track).toBe(local);
    expect((db.sql.query("SELECT track FROM likes WHERE key = 'r:bad'").get() as { track: string }).track).toBe('not json');
  });
});
