// The Subsonic adapter answers Blednify paths with Blednify shapes (core/subsonic.ts).
import { afterEach, describe, expect, test } from 'bun:test';

import { md5 } from '../src/core/md5';
import type { ApiServerPlaylist, ApiServerPlaylistDetail } from '../src/core/api';
import {
  mapLyrics,
  mapPlaylist,
  mapPlaylistDetail,
  mapSong,
  splitPath,
  subsonicAuthWithSalt,
  subsonicCoverUrl,
  isSubsonicId,
  subsonicGet,
  subsonicIds,
  subsonicStreamUrl,
} from '../src/core/subsonic';

const auth = subsonicAuthWithSalt('demo', 'demo-pass-123', '407c5e');
const base = 'https://music.example';
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** Serves `routes[method]` for /rest/<method>.view and records every call. */
function serve(routes: Record<string, (q: URLSearchParams) => unknown>) {
  const calls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    const method = url.pathname.replace(/^\/rest\//, '').replace(/\.view$/, '');
    calls.push(`${method}?${url.searchParams}`);
    const route = routes[method];
    const body = route
      ? { 'subsonic-response': { status: 'ok', version: '1.16.1', ...(route(url.searchParams) as object) } }
      : { 'subsonic-response': { status: 'failed', error: { code: 0, message: `no ${method}` } } };
    return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  return calls;
}

const song = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  title: `Song ${id}`,
  artist: 'Artist',
  album: 'Album',
  albumId: 'al1',
  artistId: 'ar1',
  track: 1,
  duration: 200,
  suffix: 'flac',
  contentType: 'audio/flac',
  coverArt: `mf-${id}`,
  size: 1000,
  bitRate: 900,
  created: '2026-01-01T00:00:00Z',
  ...extra,
});

describe('auth', () => {
  test('md5 matches the token a Navidrome server issues', () => {
    expect(md5('')).toBe('d41d8cd98f00b204e9800998ecf8427e');
    expect(auth.t).toBe('18e486746caad539d1d1a4eb47f567a3');
    expect(md5('пароль')).toBe('e242f36f4f95f12966da8fa2efd59992');
  });

  test('stream and cover URLs carry token auth', () => {
    expect(subsonicStreamUrl(base, auth, 'a b')).toBe(`${base}/rest/stream.view?id=a%20b&u=demo&t=${auth.t}&s=407c5e&v=1.16.1&c=Blednify`);
    mapSong(song('s1'));
    expect(subsonicCoverUrl(base, auth, 's1')).toContain('getCoverArt.view?id=mf-s1&');
    expect(subsonicCoverUrl(base, auth, 'al-9')).toContain('id=al-9&');
  });
});

describe('mapping', () => {
  test('song → ApiTrack', () => {
    const t = mapSong(song('s2', { displayArtist: 'A & B', samplingRate: 44100, bitDepth: 16 }));
    expect(t).toMatchObject({ id: 's2', artist: 'A & B', durationMs: 200_000, codec: 'FLAC', lossless: true, sampleRate: 44100, hasArtwork: true });
  });

  test('OpenSubsonic replayGain maps to the track fields; a song without it says "none"', () => {
    const t = mapSong(song('s3', { replayGain: { trackGain: -7.1, albumGain: -6.4, trackPeak: 0.97, albumPeak: 1 } }));
    expect(t).toMatchObject({ rgTrackGain: -7.1, rgTrackPeak: 0.97, rgAlbumGain: -6.4, rgAlbumPeak: 1 });
    expect(mapSong(song('s4'))).toMatchObject({ rgTrackGain: null, rgTrackPeak: null, rgAlbumGain: null, rgAlbumPeak: null });
    expect(mapSong(song('s5', { replayGain: { trackGain: Number.NaN } })).rgTrackGain).toBeNull();
  });

  test('structured lyrics: synced lines minus the offset; plain fallback', () => {
    const l = mapLyrics({ status: 'ok', lyricsList: { structuredLyrics: [{ synced: true, offset: 100, line: [{ start: 1100, value: 'b' }, { start: 600, value: 'a' }] }] } });
    expect(l?.synced).toEqual([{ timeMs: 500, text: 'a' }, { timeMs: 1000, text: 'b' }]);
    expect(mapLyrics({ status: 'ok', lyrics: { value: ' la la ' } })).toMatchObject({ synced: null, plain: 'la la' });
    expect(mapLyrics({ status: 'ok' })).toBeNull();
  });

  test('playlist → ApiServerPlaylist', () => {
    const p = mapPlaylist({ id: 'pl1', name: ' Road trip ', owner: 'demo', public: true, songCount: 12, duration: 3000, coverArt: 'pl-pl1', changed: '2026-12-01T00:00:00Z', comment: '' });
    expect(p).toEqual({
      id: 'pl1',
      name: 'Road trip',
      owner: 'demo',
      comment: null,
      public: true,
      trackCount: 12,
      durationMs: 3_000_000,
      artworkTrackId: 'pl-pl1',
      updatedAt: '2026-12-01T00:00:00Z',
    });
    expect(mapPlaylist({ id: 'x' })).toMatchObject({ name: 'Untitled playlist', owner: null, trackCount: 0, artworkTrackId: null, updatedAt: '' });
  });

  test('playlist detail keeps the server order and repeats, and skips folders', () => {
    const d = mapPlaylistDetail({ id: 'pl1', name: 'Mix', entry: [song('b'), song('a'), song('b'), { id: 'dir', isDir: true }] });
    expect(d.tracks.map((t) => t.id)).toEqual(['b', 'a', 'b']);
    expect(d.trackCount).toBe(3);
    // A single entry may come as an object instead of an array (XML-to-JSON servers).
    expect(mapPlaylistDetail({ id: 'one', entry: song('s') as never }).tracks).toHaveLength(1);
  });

  test('splitPath decodes the query', () => {
    const [p, q] = splitPath('/api/search?q=hey%20ruth&limit=5&x');
    expect(p).toBe('/api/search');
    expect(q.get('q')).toBe('hey ruth');
    expect(q.get('x')).toBe('');
  });
});

describe('subsonicGet', () => {
  test('search maps all three kinds', async () => {
    serve({ search3: () => ({ searchResult3: { song: [song('s1')], album: [{ id: 'al1', name: 'Album', songCount: 3, coverArt: 'al-al1' }], artist: [{ id: 'ar1', name: 'Artist', albumCount: 2 }] } }) });
    const r = await subsonicGet<{ tracks: unknown[]; albums: { artworkTrackId: string }[]; artists: { albumCount: number }[] }>(base, auth, '/api/search?q=x&limit=10');
    expect(r.tracks).toHaveLength(1);
    expect(r.albums[0]!.artworkTrackId).toBe('al-al1');
    expect(r.artists[0]!.albumCount).toBe(2);
  });

  test('track pages say there is more while pages come back full', async () => {
    serve({ search3: (q) => ({ searchResult3: { song: Array.from({ length: Number(q.get('songCount')) === 2 && q.get('songOffset') === '2' ? 1 : 2 }, (_, i) => song(`s${i}`)) } }) });
    const first = await subsonicGet<{ total: number; items: unknown[] }>(base, auth, '/api/tracks?limit=2&offset=0');
    expect(first.total).toBe(3);
    const last = await subsonicGet<{ total: number; items: unknown[] }>(base, auth, '/api/tracks?limit=2&offset=2');
    expect(last.total).toBe(3);
  });

  test('newest songs come from the newest albums', async () => {
    serve({
      getAlbumList2: (q) => ({ albumList2: { album: q.get('offset') === '0' ? [{ id: 'n1' }, { id: 'n2' }] : [] } }),
      getAlbum: (q) => ({ album: { id: q.get('id'), name: 'X', song: [song(`${q.get('id')}-1`), song(`${q.get('id')}-2`)] } }),
    });
    const r = await subsonicGet<{ items: { id: string }[]; total: number }>(base, auth, '/api/tracks?sort=added&limit=3');
    expect(r.items.map((t) => t.id)).toEqual(['n1-1', 'n1-2', 'n2-1']);
  });

  test('artist detail gathers the tracks of every album', async () => {
    serve({
      getArtist: () => ({ artist: { id: 'ar1', name: 'Artist', album: [{ id: 'a' }, { id: 'b' }] } }),
      getAlbum: (q) => ({ album: { id: q.get('id'), song: [song(`${q.get('id')}1`)] } }),
    });
    const r = await subsonicGet<{ trackCount: number; tracks: unknown[]; albums: unknown[] }>(base, auth, '/api/artists/ar1');
    expect(r.trackCount).toBe(2);
    expect(r.albums).toHaveLength(2);
  });

  test('songs of the server used before (Jellyfin or Blednify ids) are not looked up or fetched here', async () => {
    const jf = 'a'.repeat(32);
    const bl = 'ae13c7c3278e56b3';
    const nav = 'Xz0qEr7kLm2pQw9sNt4vYb'; // Navidrome: 22 characters
    const calls = serve({ getSong: (q) => ({ song: song(String(q.get('id'))) }) });
    const r = await subsonicGet<{ items: { id: string }[] }>(base, auth, `/api/tracks/lookup?ids=${[jf, nav, bl, 'tr-12', '4711'].join(',')}`);
    expect(r.items.map((t) => t.id)).toEqual([nav, 'tr-12', '4711']);
    expect(calls).toHaveLength(3); // the two foreign ids cost no request
    const e = await subsonicGet(base, auth, `/api/tracks/${jf}`).catch((x: { status: number }) => x);
    expect((e as { status: number }).status).toBe(404);
    expect(calls).toHaveLength(3);
    expect(await subsonicGet(base, auth, `/api/tracks/${nav}`)).toMatchObject({ id: nav });
  });

  test('the id shapes of the other servers', () => {
    expect(['a'.repeat(32), 'ae13c7c3278e56b3', 'AE13C7C3278E56B3'].some(isSubsonicId)).toBe(false);
    expect(['Xz0qEr7kLm2pQw9sNt4vYb', 'tr-12', '4711', 'al-9', '550e8400-e29b-41d4-a716-446655440000'].every(isSubsonicId)).toBe(true);
    expect(subsonicIds(['4711', 'a'.repeat(32)])).toEqual(['4711']);
  });

  test('never reports songs as gone', async () => {
    const calls = serve({});
    expect(await subsonicGet(base, auth, '/api/tracks/gone?ids=a,b')).toEqual({ gone: [] });
    expect(calls).toHaveLength(0);
  });

  test('lyrics fall back to getLyrics, then to none', async () => {
    serve({ getSong: () => ({ song: song('s1') }), getLyrics: () => ({ lyrics: { value: 'words' } }) });
    expect(await subsonicGet(base, auth, '/api/tracks/s1/lyrics')).toMatchObject({ plain: 'words' });
    serve({});
    expect(await subsonicGet(base, auth, '/api/tracks/s1/lyrics')).toMatchObject({ synced: null, plain: null });
  });

  test('server playlists: the list and one playlist with its songs', async () => {
    const calls = serve({
      getPlaylists: () => ({ playlists: { playlist: [{ id: 'p1', name: 'One', songCount: 2, owner: 'demo', coverArt: 'pl-p1' }, { id: 'p2', name: 'Two', songCount: 0, owner: 'other' }] } }),
      getPlaylist: (q) => (q.get('id') === 'p 1' ? { playlist: { id: 'p 1', name: 'One', songCount: 2, duration: 400, entry: [song('s1'), song('s2')] } } : null),
    });
    const all = await subsonicGet<{ items: ApiServerPlaylist[] }>(base, auth, '/api/server-playlists');
    expect(all.items.map((p) => [p.id, p.name, p.trackCount, p.owner])).toEqual([
      ['p1', 'One', 2, 'demo'],
      ['p2', 'Two', 0, 'other'],
    ]);
    const one = await subsonicGet<ApiServerPlaylistDetail>(base, auth, `/api/server-playlists/${encodeURIComponent('p 1')}`);
    expect(one).toMatchObject({ id: 'p 1', name: 'One', trackCount: 2, durationMs: 400_000 });
    expect(one.tracks.map((t) => t.id)).toEqual(['s1', 's2']);
    expect(calls.at(-1)).toContain('id=p+1');
  });

  test('a server with no playlists lists none; an unknown one is not found', async () => {
    serve({ getPlaylists: () => ({ playlists: {} }), getPlaylist: () => ({}) });
    expect(await subsonicGet(base, auth, '/api/server-playlists')).toEqual({ items: [] });
    await expect(subsonicGet(base, auth, '/api/server-playlists/nope')).rejects.toMatchObject({ status: 404 });
  });

  test('a wrong login and unknown paths are errors with a status', async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ 'subsonic-response': { status: 'failed', error: { code: 40, message: 'x' } } }))) as unknown as typeof fetch;
    await expect(subsonicGet(base, auth, '/api/albums')).rejects.toMatchObject({ status: 401, message: 'Wrong username or password' });
    await expect(subsonicGet(base, auth, '/api/imports')).rejects.toMatchObject({ status: 404 });
  });
});
