// The Jellyfin adapter answers Blednify paths with Blednify shapes (core/jellyfin.ts, core/jellyfin-pure.ts).
// The item shapes below are trimmed copies of what a real Jellyfin server answers.
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import {
  JellyfinError,
  authorizationHeader,
  coverId as coverIdOf,
  forgetLibraries,
  isJellyfinCoverUrl,
  isJellyfinId,
  isRefusal,
  jellyfinCoverIdOf,
  jellyfinCoverUrl,
  jellyfinGet,
  jellyfinLogin,
  jellyfinLogout,
  staleJellyfinLogin,
  jellyfinHlsUrl,
  isJellyfinHlsUrl,
  jellyfinStreamUrl,
  mapAlbum,
  mapArtist,
  mapLyrics,
  mapPlaylist,
  mapSong,
  markPlayed,
  mimeOfContainer,
  msToTicks,
  parsePublicInfo,
  playingBody,
  probeJellyfin,
  setFavourite,
  statusMessage,
  stoppedBody,
  ticksToMs,
  jellyfinClient,
  type JellyfinAuth,
  type JfItem,
} from '../src/core/jellyfin';

const base = 'https://jf.example';
const auth: JellyfinAuth = { user: 'demo', token: 'tok/en+1', userId: 'a'.repeat(32), deviceId: 'dev-1' };
const ID = (n: number) => n.toString(16).padStart(32, '0');
const realFetch = globalThis.fetch;
beforeEach(() => forgetLibraries());
afterEach(() => {
  globalThis.fetch = realFetch;
});

const flacSong: JfItem = {
  Id: ID(1),
  Name: 'Lossless One',
  Type: 'Audio',
  Container: 'flac',
  RunTimeTicks: 600000000,
  ProductionYear: 2017,
  IndexNumber: 1,
  ParentIndexNumber: 2,
  DateCreated: '2026-12-15T01:42:47.7657366Z',
  Genres: ['Rock', 'Indie'],
  Artists: ['Test Artist', 'Guest'],
  ArtistItems: [{ Id: ID(50), Name: 'Test Artist' }],
  Album: 'Lossless Album',
  AlbumId: ID(40),
  AlbumPrimaryImageTag: 'albumtag',
  AlbumArtist: 'Album Artist',
  AlbumArtists: [{ Id: ID(51), Name: 'Album Artist' }],
  ImageTags: { Primary: 'songtag' },
  NormalizationGain: -7.5,
  MediaSources: [
    {
      Container: 'flac',
      Size: 10056323,
      Bitrate: 1340843,
      MediaStreams: [
        { Type: 'Audio', Codec: 'flac', BitRate: 1340843, SampleRate: 44100, BitDepth: 24, Channels: 2 },
        { Type: 'EmbeddedImage', Codec: 'png' },
      ],
    },
  ],
};

describe('ids and ticks', () => {
  test('Jellyfin ids are 32 hex digits, never a Blednify (16) or Navidrome (22) id', () => {
    expect(isJellyfinId(ID(7))).toBe(true);
    expect(isJellyfinId('ea206178636729acd52c7918484ed9d9')).toBe(true);
    expect(isJellyfinId('ea206178636729ac')).toBe(false); // Blednify: 16 hex
    expect(isJellyfinId('2bVSxsGkYh9JbnVnhBjDMk')).toBe(false); // Navidrome: 22 chars
    expect(isJellyfinId('ea206178-6367-29ac-d52c-7918484ed9d9')).toBe(false);
    expect(isJellyfinId('')).toBe(false);
  });

  test('ticks are 10,000 per millisecond', () => {
    expect(msToTicks(1500)).toBe(15_000_000);
    expect(ticksToMs(600000000)).toBe(60_000);
    expect(ticksToMs(undefined)).toBe(0);
    expect(msToTicks(-5)).toBe(0);
  });
});

describe('authorization header', () => {
  test('names the client, device, install and version, and adds the token once signed in', () => {
    const h = authorizationHeader({ device: 'Android phone', version: '0.2.2' }, { deviceId: 'dev-1' });
    expect(h).toBe('MediaBrowser Client="Blednify", Device="Android%20phone", DeviceId="dev-1", Version="0.2.2"');
    const signed = authorizationHeader({ device: 'Android phone', version: '0.2.2' }, { deviceId: 'dev-1', token: 'abc' });
    expect(signed.endsWith(', Token="abc"')).toBe(true);
  });

  test('url-encodes values so a quote or a non-ASCII name cannot break the header', () => {
    const h = authorizationHeader({ device: 'Vitalik "Pixel" Телефон', version: '1' }, { deviceId: 'd' });
    expect(h).not.toContain('Телефон');
    expect(h.match(/"/g)!.length).toBe(8); // four quoted values, nothing else
    expect(decodeURIComponent(/Device="([^"]*)"/.exec(h)![1]!)).toBe('Vitalik "Pixel" Телефон');
  });
});

describe('URL builders', () => {
  test('Original: the universal endpoint with every container direct, no bitrate cap', () => {
    const url = jellyfinStreamUrl(base, auth, ID(1), null);
    expect(url.startsWith(`${base}/Audio/${ID(1)}/universal?`)).toBe(true);
    expect(url).toContain('ApiKey=tok%2Fen%2B1');
    expect(url).toContain('api_key=tok%2Fen%2B1');
    expect(url).toContain(`userId=${'a'.repeat(32)}`);
    expect(url).toContain('deviceId=dev-1');
    expect(url).toMatch(/container=[a-z0-9,]*flac[a-z0-9,]*/);
    expect(url).not.toContain('maxStreamingBitrate');
    expect(url).not.toContain('transcoding');
  });

  test('a quality asks for AAC at most that many bits per second', () => {
    const url = jellyfinStreamUrl(base, auth, ID(1), 160);
    expect(url).toContain('maxStreamingBitrate=160000');
    expect(url).toContain('audioCodec=aac');
    expect(url).toContain('transcodingContainer=aac');
    expect(url).toContain('transcodingProtocol=http');
    expect(jellyfinStreamUrl(base, auth, ID(1), 96)).toContain('maxStreamingBitrate=96000');
    expect(jellyfinStreamUrl(base, auth, ID(1), 256)).toContain('maxStreamingBitrate=256000');
  });

  test('HLS: the playlist endpoint with the token, the rate as audioBitRate, and nothing of a download', () => {
    const url = jellyfinHlsUrl(base, auth, ID(1), 160);
    expect(url.startsWith(`${base}/Audio/${ID(1)}/main.m3u8?`)).toBe(true);
    expect(isJellyfinHlsUrl(url)).toBe(true);
    expect(isJellyfinHlsUrl(jellyfinStreamUrl(base, auth, ID(1), 160))).toBe(false);
    expect(url).toContain('ApiKey=tok%2Fen%2B1');
    expect(url).toContain('audioBitRate=160000');
    expect(url).toContain('maxStreamingBitrate=160000');
    expect(url).toContain('audioCodec=aac');
    expect(url).toContain('segmentContainer=ts');
    expect(url).toContain('transcodingProtocol=hls');
    expect(url).toContain(`mediaSourceId=${ID(1)}`);
    expect(jellyfinHlsUrl(base, auth, ID(1), 96)).toContain('audioBitRate=96000');
  });

  test('covers are /Items/{id}/Images/Primary, recognised and re-readable', () => {
    const url = jellyfinCoverUrl(base, auth, ID(40));
    expect(url).toBe(`${base}/Items/${ID(40)}/Images/Primary?ApiKey=tok%2Fen%2B1&api_key=tok%2Fen%2B1`);
    expect(isJellyfinCoverUrl(url)).toBe(true);
    expect(jellyfinCoverIdOf(url)).toBe(ID(40));
    expect(isJellyfinCoverUrl(`${base}/api/tracks/${ID(1)}/artwork`)).toBe(false);
    expect(isJellyfinCoverUrl(`${base}/rest/getCoverArt.view?id=${ID(1)}`)).toBe(false);
    expect(jellyfinCoverIdOf('https://x/y')).toBeNull();
  });
});

describe('mapping', () => {
  test('a FLAC song with its own cover and a ReplayGain tag', () => {
    const t = mapSong(flacSong);
    expect(t).toMatchObject({
      id: ID(1),
      title: 'Lossless One',
      artist: 'Test Artist, Guest',
      artistId: ID(50),
      album: 'Lossless Album',
      albumId: ID(40),
      durationMs: 60_000,
      trackNumber: 1,
      discNumber: 2,
      year: 2017,
      genre: 'Rock',
      mimeType: 'audio/flac',
      sizeBytes: 10056323,
      bitrate: 1341,
      hasArtwork: true,
      codec: 'flac',
      sampleRate: 44100,
      bitDepth: 24,
      lossless: true,
      edited: false,
      rgTrackGain: -7.5,
      rgTrackPeak: null,
      rgAlbumGain: null,
      rgAlbumPeak: null,
    });
    expect(t.addedAt).toBe('2026-12-15T01:42:47.7657366Z');
  });

  test('a song without its own cover uses its album cover, remembered by song id', () => {
    const song: JfItem = { ...flacSong, Id: ID(2), ImageTags: {}, NormalizationGain: undefined };
    const t = mapSong(song);
    expect(t.hasArtwork).toBe(true);
    expect(t.rgTrackGain).toBeNull();
    // The cover builder in api.ts goes through coverId(): the album's id, not the song's.
    expect(coverIdOf(ID(2))).toBe(ID(40));
    // A song restored from storage was never mapped in this run: its album's id is asked (the album has the cover).
    expect(coverIdOf(ID(77), ID(40))).toBe(ID(40));
    expect(coverIdOf(ID(77))).toBe(ID(77));
    expect(coverIdOf(ID(77), 'ea206178636729ac')).toBe(ID(77)); // not a Jellyfin album id
    // Own art with no album art: its own id.
    mapSong({ Id: ID(5), Name: 'Own art', ImageTags: { Primary: 't' } });
    expect(coverIdOf(ID(5), ID(40))).toBe(ID(5));
    // A song with no cover anywhere has none.
    const bare = mapSong({ Id: ID(3), Name: 'Bare', ImageTags: {} });
    expect(bare.hasArtwork).toBe(false);
    expect(coverIdOf(ID(3))).toBe(ID(3));
  });

  test('missing tags get the same placeholders as the other servers', () => {
    const t = mapSong({ Id: ID(4), RunTimeTicks: 400000000, Container: 'wav' });
    expect(t).toMatchObject({ title: 'Unknown title', artist: 'Unknown Artist', album: 'Unknown Album', albumId: '', artistId: '', trackNumber: null, year: null, genre: null, mimeType: 'audio/wav', bitrate: null, lossless: false });
  });

  test('containers map to mime types (ffprobe lists included)', () => {
    expect(mimeOfContainer('mov,mp4,m4a,3gp,3g2,mj2')).toBe('audio/mp4');
    expect(mimeOfContainer('mp3')).toBe('audio/mpeg');
    expect(mimeOfContainer('ogg')).toBe('audio/ogg');
    expect(mimeOfContainer('opus')).toBe('audio/opus');
    expect(mimeOfContainer(undefined)).toBe('audio/mpeg');
  });

  test('lossless codecs are recognised, lossy ones are not', () => {
    const codec = (c: string) => mapSong({ Id: ID(9), MediaSources: [{ MediaStreams: [{ Type: 'Audio', Codec: c }] }] }).lossless;
    expect(['flac', 'alac', 'pcm_s16le', 'wavpack', 'ape'].map(codec)).toEqual([true, true, true, true, true]);
    expect(['mp3', 'aac', 'opus', 'vorbis'].map(codec)).toEqual([false, false, false, false]);
  });

  test('albums, artists and playlists', () => {
    expect(
      mapAlbum({ Id: ID(40), Name: 'Lossless Album', AlbumArtist: 'Album Artist', AlbumArtists: [{ Id: ID(51), Name: 'Album Artist' }], ProductionYear: 2017, ChildCount: 12, RunTimeTicks: 36_000_000_000, ImageTags: { Primary: 't' } }),
    ).toEqual({ id: ID(40), title: 'Lossless Album', artist: 'Album Artist', artistId: ID(51), year: 2017, trackCount: 12, durationMs: 3_600_000, artworkTrackId: ID(40) });
    expect(mapAlbum({ Id: ID(41), ImageTags: {} })).toMatchObject({ title: 'Unknown Album', artist: 'Unknown Artist', artworkTrackId: null, trackCount: 0 });
    expect(mapArtist({ Id: ID(50), Name: 'Test Artist', AlbumCount: 2, SongCount: 20, ImageTags: {} })).toEqual({ id: ID(50), name: 'Test Artist', albumCount: 2, trackCount: 20, artworkTrackId: null });
    expect(mapPlaylist({ Id: ID(60), Name: ' Road trip ', ChildCount: 7, RunTimeTicks: 18_000_000_000, DateCreated: '2026-12-01T00:00:00Z', DateLastSaved: '2026-12-02T00:00:00Z' })).toEqual({
      id: ID(60),
      name: 'Road trip',
      owner: null,
      comment: null,
      public: false,
      trackCount: 7,
      durationMs: 1_800_000,
      artworkTrackId: null,
      updatedAt: '2026-12-02T00:00:00Z',
    });
  });

  test('lyrics: synced lines (ticks) become timeMs; plain text stays plain; none is null', () => {
    expect(
      mapLyrics({ Metadata: {}, Lyrics: [{ Text: 'Second', Start: 50000000 }, { Text: 'First', Start: 0 }] }),
    ).toEqual({ synced: [{ timeMs: 0, text: 'First' }, { timeMs: 5000, text: 'Second' }], plain: 'Second\nFirst', instrumental: false, source: 'embedded' });
    expect(mapLyrics({ Lyrics: [{ Text: 'One' }, { Text: 'Two' }] })).toEqual({ synced: null, plain: 'One\nTwo', instrumental: false, source: 'embedded' });
    // The offset is subtracted, never below zero.
    expect(mapLyrics({ Metadata: { Offset: 10_000_000 }, Lyrics: [{ Text: 'a', Start: 5_000_000 }, { Text: 'b', Start: 30_000_000 }] })!.synced).toEqual([{ timeMs: 0, text: 'a' }, { timeMs: 2000, text: 'b' }]);
    // A server that says the lyrics are not synced wins over stray start values.
    expect(mapLyrics({ Metadata: { IsSynced: false }, Lyrics: [{ Text: 'x', Start: 0 }] })!.synced).toBeNull();
    expect(mapLyrics({ Lyrics: [] })).toBeNull();
    expect(mapLyrics(null)).toBeNull();
  });
});

describe('errors', () => {
  test('status codes become plain language', () => {
    expect(statusMessage(401, true)).toBe('Wrong username or password');
    expect(statusMessage(401)).toContain('sign in again');
    expect(statusMessage(403, true)).toContain("can't sign in");
    expect(statusMessage(404)).toBe('Not found');
    expect(statusMessage(500)).toContain('HTTP 500');
    expect(statusMessage(503)).toContain('HTTP 503');
  });

  test('only a "no" answer is a refusal; an unreachable or failing server is retried', () => {
    expect(isRefusal(new JellyfinError('x', 404))).toBe(true);
    expect(isRefusal(new JellyfinError('x', 400))).toBe(true);
    expect(isRefusal(new JellyfinError('x', 401))).toBe(false);
    expect(isRefusal(new JellyfinError('x', 500))).toBe(false);
    expect(isRefusal(new Error('network'))).toBe(false);
  });

  test('public info: Jellyfin only', () => {
    expect(parsePublicInfo({ ProductName: 'Jellyfin Server', ServerName: 'home', Version: '10.10.3' })).toEqual({ name: 'home', version: '10.10.3' });
    expect(parsePublicInfo({ ProductName: 'Emby Server' })).toBeNull();
    expect(parsePublicInfo({})).toBeNull();
    expect(parsePublicInfo('<html>')).toBeNull();
    expect(parsePublicInfo(null)).toBeNull();
  });
});

describe('play report bodies', () => {
  test('now playing / progress', () => {
    expect(playingBody({ id: ID(1), sessionId: 'abc', positionMs: 2500, transcoding: false })).toEqual({
      ItemId: ID(1),
      MediaSourceId: ID(1),
      PlaySessionId: 'abc',
      PositionTicks: 25_000_000,
      IsPaused: false,
      IsMuted: false,
      CanSeek: true,
      PlayMethod: 'DirectStream',
    });
    expect(playingBody({ id: ID(1), sessionId: 'abc', positionMs: 0, transcoding: true })).toMatchObject({ CanSeek: false, PlayMethod: 'Transcode' });
  });

  test('stopped at the end of the song is what counts a play', () => {
    expect(stoppedBody({ id: ID(1), sessionId: 's', positionMs: 60_000 })).toEqual({ ItemId: ID(1), MediaSourceId: ID(1), PlaySessionId: 's', PositionTicks: 600_000_000 });
    expect(stoppedBody({ id: ID(1), positionMs: 1 })).not.toHaveProperty('PlaySessionId');
  });
});

// --- Against a fake server -----------------------------------------------------------------------------

type Req = { method: string; path: string; query: URLSearchParams; headers: Headers; body: unknown };

/** Serves `routes['METHOD /path']` and records every request. */
function serve(routes: Record<string, (r: Req) => { status?: number; body?: unknown } | unknown>) {
  const calls: Req[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    const req: Req = { method, path: url.pathname, query: url.searchParams, headers: new Headers(init?.headers), body: init?.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(req);
    const route = routes[`${method} ${url.pathname}`];
    if (!route) return new Response('not found', { status: 404 });
    const r = route(req) as { status?: number; body?: unknown };
    const status = r && typeof r === 'object' && 'status' in r ? (r.status ?? 200) : 200;
    const body = r && typeof r === 'object' && 'status' in r ? r.body : r;
    if (status === 204 || body === undefined) return new Response(null, { status: status === 200 ? 204 : status });
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  return calls;
}

const LIB = 'b'.repeat(32);
const views = { 'GET /UserViews': () => ({ Items: [{ Id: LIB, Name: 'Music', CollectionType: 'music' }, { Id: ID(99), Name: 'Movies', CollectionType: 'movies' }] }) };
const get = <T,>(path: string) => jellyfinGet<T>(base, auth, path);

describe('jellyfinGet', () => {
  test('songs: one music library is the parent; paging and total come from the server', async () => {
    const calls = serve({ ...views, 'GET /Items': () => ({ Items: [flacSong], TotalRecordCount: 222 }) });
    const r = await get<{ items: { id: string }[]; total: number; limit: number; offset: number }>('/api/tracks?sort=added&limit=50&offset=100');
    expect(r).toMatchObject({ total: 222, limit: 50, offset: 100 });
    expect(r.items[0]!.id).toBe(ID(1));
    const q = calls.find((c) => c.path === '/Items')!.query;
    expect(q.get('parentId')).toBe(LIB);
    expect(q.get('includeItemTypes')).toBe('Audio');
    expect(q.get('recursive')).toBe('true');
    expect(q.get('sortBy')).toBe('DateCreated,SortName');
    expect(q.get('sortOrder')).toBe('Descending');
    expect(q.get('startIndex')).toBe('100');
    expect(q.get('userId')).toBe(auth.userId);
    expect(calls[0]!.headers.get('authorization')).toContain(`Token="${encodeURIComponent(auth.token)}"`);
  });

  test('a total below the items returned (Jellyfin 10.10 counts one artist fewer than it lists) is raised to what the page holds', async () => {
    const artist = (n: number) => ({ Id: ID(70 + n), Name: `Artist ${n}`, ImageTags: {} });
    serve({ ...views, 'GET /Artists': () => ({ Items: [artist(1), artist(2), artist(3)], TotalRecordCount: 2 }) });
    const r = await get<{ items: unknown[]; total: number }>('/api/artists?limit=500');
    expect([r.items.length, r.total]).toEqual([3, 3]);
    // A full page the total undercounts is asked again; an exact total (even on a full page) is left alone.
    const full = await get<{ total: number }>('/api/artists?limit=3');
    expect(full.total).toBe(4);
    serve({ ...views, 'GET /Artists': () => ({ Items: [artist(1), artist(2), artist(3)], TotalRecordCount: 9 }) });
    expect((await get<{ total: number }>('/api/artists?limit=3')).total).toBe(9);
    serve({ ...views, 'GET /Artists': () => ({ Items: [artist(1), artist(2), artist(3)], TotalRecordCount: 3 }) });
    expect((await get<{ total: number }>('/api/artists?limit=3')).total).toBe(3);
  });

  test('several music libraries: no single parent', async () => {
    const calls = serve({
      'GET /UserViews': () => ({ Items: [{ Id: LIB, CollectionType: 'music' }, { Id: ID(98), CollectionType: 'music' }] }),
      'GET /Items': () => ({ Items: [], TotalRecordCount: 0 }),
    });
    await get('/api/tracks');
    expect(calls.find((c) => c.path === '/Items')!.query.has('parentId')).toBe(false);
  });

  test('an account with no music library says so', async () => {
    serve({ 'GET /UserViews': () => ({ Items: [{ Id: ID(99), CollectionType: 'movies' }] }) });
    const e = await get('/api/albums').catch((x: unknown) => x);
    expect(e).toBeInstanceOf(JellyfinError);
    expect((e as JellyfinError).code).toBe('no-music');
    expect((e as JellyfinError).message).toContain('no music library');
  });

  test('the library list is asked once for a burst of requests', async () => {
    const calls = serve({ ...views, 'GET /Items': () => ({ Items: [] }), 'GET /Artists': () => ({ Items: [] }) });
    await Promise.all([get('/api/albums'), get('/api/artists')]);
    await get('/api/tracks');
    expect(calls.filter((c) => c.path === '/UserViews').length).toBeLessThanOrEqual(2);
    await get('/api/tracks');
    const before = calls.filter((c) => c.path === '/UserViews').length;
    await get('/api/albums');
    expect(calls.filter((c) => c.path === '/UserViews').length).toBe(before);
  });

  test('search asks for songs, albums and artists', async () => {
    const calls = serve({
      ...views,
      'GET /Items': (r) => (r.query.get('includeItemTypes') === 'Audio' ? { Items: [flacSong] } : { Items: [{ Id: ID(40), Name: 'Lossless Album', ImageTags: {} }] }),
      'GET /Artists': () => ({ Items: [{ Id: ID(50), Name: 'Test Artist' }] }),
    });
    const r = await get<{ tracks: unknown[]; albums: unknown[]; artists: unknown[] }>('/api/search?q=loss&limit=20');
    expect([r.tracks.length, r.albums.length, r.artists.length]).toEqual([1, 1, 1]);
    expect(calls.filter((c) => c.query.get('searchTerm') === 'loss').length).toBe(3);
  });

  test('lookup: only Jellyfin-shaped ids are asked for (others are another server\'s)', async () => {
    const calls = serve({ 'GET /Items': () => ({ Items: [flacSong] }) });
    const r = await get<{ items: { id: string }[] }>(`/api/tracks/lookup?ids=${ID(1)},ea206178636729ac,2bVSxsGkYh9JbnVnhBjDMk`);
    expect(r.items.map((t) => t.id)).toEqual([ID(1)]);
    expect(calls[0]!.query.get('ids')).toBe(ID(1));
    const none = await get<{ items: unknown[] }>('/api/tracks/lookup?ids=ea206178636729ac');
    expect(none.items).toEqual([]);
    expect(calls.length).toBe(1);
  });

  test('gone is always empty: a Jellyfin server has no record of deletions', async () => {
    expect(await get('/api/tracks/gone?ids=x')).toEqual({ gone: [] });
  });

  test('a song by id, an unknown id and a foreign id', async () => {
    serve({ 'GET /Items': (r) => (r.query.get('ids') === ID(1) ? { Items: [flacSong] } : { Items: [] }) });
    expect((await get<{ id: string }>(`/api/tracks/${ID(1)}`)).id).toBe(ID(1));
    expect(await get(`/api/tracks/${ID(2)}`).catch((e: JellyfinError) => e.status)).toBe(404);
    expect(await get('/api/tracks/ea206178636729ac').catch((e: JellyfinError) => e.status)).toBe(404);
  });

  test('album detail: the album and its songs in disc and track order', async () => {
    const calls = serve({
      ...views,
      'GET /Items': (r) => (r.query.get('ids') ? { Items: [{ Id: ID(40), Name: 'Lossless Album', ChildCount: 1, ImageTags: { Primary: 'x' } }] } : { Items: [flacSong] }),
    });
    const r = await get<{ title: string; tracks: { id: string }[]; artworkTrackId: string }>(`/api/albums/${ID(40)}`);
    expect(r.title).toBe('Lossless Album');
    expect(r.artworkTrackId).toBe(ID(40));
    expect(r.tracks.map((t) => t.id)).toEqual([ID(1)]);
    const songs = calls.find((c) => c.query.get('parentId') === ID(40))!;
    expect(songs.query.get('sortBy')).toBe('ParentIndexNumber,IndexNumber,SortName');
  });

  test('artist detail: albums by the artist and their songs', async () => {
    const calls = serve({
      ...views,
      'GET /Items': (r) => {
        if (r.query.get('ids')) return { Items: [{ Id: ID(50), Name: 'Test Artist', AlbumCount: 1, SongCount: 1, ImageTags: {} }] };
        if (r.query.get('includeItemTypes') === 'MusicAlbum') return { Items: [{ Id: ID(40), Name: 'Lossless Album' }] };
        return { Items: [flacSong] };
      },
    });
    const r = await get<{ name: string; albums: unknown[]; tracks: unknown[]; trackCount: number }>(`/api/artists/${ID(50)}`);
    expect([r.name, r.albums.length, r.tracks.length, r.trackCount]).toEqual(['Test Artist', 1, 1, 1]);
    // Both lists use artistIds: an artist also shows on albums credited to someone else (compilations, features).
    expect(calls.filter((c) => c.query.get('artistIds') === ID(50)).length).toBe(2);
  });

  test('lyrics: mapped; a 404 is "none", other failures surface', async () => {
    serve({ [`GET /Audio/${ID(1)}/Lyrics`]: () => ({ Metadata: {}, Lyrics: [{ Text: 'hi', Start: 10_000_000 }] }), [`GET /Audio/${ID(2)}/Lyrics`]: () => ({ status: 404 }), [`GET /Audio/${ID(3)}/Lyrics`]: () => ({ status: 500 }) });
    expect((await get<{ synced: { timeMs: number }[] }>(`/api/tracks/${ID(1)}/lyrics`)).synced[0]!.timeMs).toBe(1000);
    expect(await get(`/api/tracks/${ID(2)}/lyrics`)).toEqual({ synced: null, plain: null, instrumental: false, source: null });
    expect(await get(`/api/tracks/${ID(3)}/lyrics`).catch((e: JellyfinError) => e.status)).toBe(500);
  });

  test('a server with no playlists answers an empty list', async () => {
    serve({ 'GET /Items': () => ({ Items: [], TotalRecordCount: 0 }) });
    expect(await get('/api/server-playlists')).toEqual({ items: [] });
  });

  test('server playlists: audio ones only, then one with its songs', async () => {
    serve({
      'GET /Items': () => ({ Items: [{ Id: ID(60), Name: 'Mix', MediaType: 'Audio', ChildCount: 1 }, { Id: ID(61), Name: 'Films', MediaType: 'Video', ChildCount: 3 }] }),
    });
    const list = await get<{ items: { id: string }[] }>('/api/server-playlists');
    expect(list.items.map((p) => p.id)).toEqual([ID(60)]);
    serve({
      'GET /Items': () => ({ Items: [{ Id: ID(60), Name: 'Mix', MediaType: 'Audio' }] }),
      [`GET /Playlists/${ID(60)}/Items`]: () => ({ Items: [flacSong, { ...flacSong, Id: ID(2) }] }),
    });
    const d = await get<{ name: string; trackCount: number; tracks: { id: string }[] }>(`/api/server-playlists/${ID(60)}`);
    expect([d.name, d.trackCount, d.tracks.map((t) => t.id)]).toEqual(['Mix', 2, [ID(1), ID(2)]]);
  });

  test('health: name, version and the song count; a revoked token is a 401', async () => {
    serve({
      'GET /System/Info/Public': () => ({ ProductName: 'Jellyfin Server', Version: '10.10.3' }),
      ...views,
      'GET /Items': () => ({ Items: [], TotalRecordCount: 222 }),
    });
    expect(await get('/api/health')).toEqual({ ok: true, name: 'jellyfin', version: '10.10.3', trackCount: 222, authRequired: false });
    serve({ 'GET /System/Info/Public': () => ({ ProductName: 'Jellyfin Server', Version: '10.10.3' }), 'GET /UserViews': () => ({ status: 401 }) });
    expect(await get('/api/health').catch((e: JellyfinError) => e.status)).toBe(401);
  });

  test('unknown paths are a 404, which the app treats as "not on this server"', async () => {
    serve({});
    expect(await get('/api/imports/1').catch((e: JellyfinError) => e.status)).toBe(404);
  });
});

describe('sign-in', () => {
  test('POST /Users/AuthenticateByName with the username and password, without a token', async () => {
    const calls = serve({ 'POST /Users/AuthenticateByName': () => ({ AccessToken: 'secret', User: { Id: auth.userId, Name: 'Demo' } }) });
    const a = await jellyfinLogin(base, ' demo ', 'pw', 'dev-9');
    expect(a).toEqual({ user: 'Demo', token: 'secret', userId: auth.userId, deviceId: 'dev-9' });
    expect(calls[0]!.body).toEqual({ Username: 'demo', Pw: 'pw' });
    expect(calls[0]!.headers.get('authorization')).toContain('DeviceId="dev-9"');
    expect(calls[0]!.headers.get('authorization')).not.toContain('Token=');
  });

  test('logging out POSTs /Sessions/Logout with the token being left, and never throws', async () => {
    const calls = serve({ 'POST /Sessions/Logout': () => ({ status: 204 }) });
    expect(await jellyfinLogout(base, auth)).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.headers.get('authorization')).toContain(`Token="${encodeURIComponent(auth.token)}"`);
    serve({ 'POST /Sessions/Logout': () => ({ status: 401, body: 'gone' }) });
    expect(await jellyfinLogout(base, auth)).toBe(false); // already ended, or refused: not an error for the caller
    const t0 = Date.now();
    expect(await jellyfinLogout(base, auth, 30, ((_u: string, init?: RequestInit) => new Promise<Response>((_, rej) => init?.signal?.addEventListener('abort', () => rej(new Error('aborted'))))) as unknown as typeof fetch)).toBe(false);
    expect(Date.now() - t0).toBeLessThan(500); // a server that doesn't answer is given up on
  });

  test('a changed connection revokes the previous sign-in unless it is the same token (only the address changed)', () => {
    const other = { ...auth, token: 'another' };
    expect(staleJellyfinLogin(auth, null)).toEqual(auth); // moved to another kind of server, or removed
    expect(staleJellyfinLogin(auth, other)).toEqual(auth); // signed in again
    expect(staleJellyfinLogin(auth, { ...auth })).toBeNull(); // same login, e.g. a new address for the same server
    expect(staleJellyfinLogin(null, auth)).toBeNull(); // nothing was signed in
    expect(staleJellyfinLogin(null, null)).toBeNull();
  });

  test('a wrong password says so', async () => {
    serve({ 'POST /Users/AuthenticateByName': () => ({ status: 401, body: 'Error processing request.' }) });
    const e = await jellyfinLogin(base, 'demo', 'nope', 'd').catch((x: unknown) => x);
    expect((e as JellyfinError).message).toBe('Wrong username or password');
    expect((e as JellyfinError).status).toBe(401);
  });

  test('probe: not Jellyfin, wrong password, no music library, and the happy path', async () => {
    serve({ 'GET /System/Info/Public': () => ({ ProductName: 'Emby Server' }) });
    expect(await probeJellyfin(base, null)).toMatchObject({ isJellyfin: false });
    serve({});
    expect(await probeJellyfin(base, null)).toMatchObject({ isJellyfin: false, error: "That address didn't answer like a Jellyfin server" });

    const info = { 'GET /System/Info/Public': () => ({ ProductName: 'Jellyfin Server', Version: '10.10.3' }) };
    serve(info);
    expect(await probeJellyfin(base, null)).toEqual({ isJellyfin: true, version: '10.10.3' });

    serve({ ...info, 'POST /Users/AuthenticateByName': () => ({ status: 401 }) });
    expect(await probeJellyfin(base, { user: 'demo', password: 'x', deviceId: 'd' })).toMatchObject({ isJellyfin: true, error: 'Wrong username or password' });

    const login = { 'POST /Users/AuthenticateByName': () => ({ AccessToken: 't', User: { Id: auth.userId, Name: 'demo' } }) };
    serve({ ...info, ...login, 'GET /UserViews': () => ({ Items: [{ Id: ID(99), CollectionType: 'tvshows' }] }) });
    const none = await probeJellyfin(base, { user: 'demo', password: 'x', deviceId: 'd' });
    expect(none).toMatchObject({ isJellyfin: true, noMusic: true });
    expect(none.error).toContain('no music library');
    expect(none.auth).toBeUndefined();

    serve({ ...info, ...login, ...views, 'GET /Items': () => ({ Items: [], TotalRecordCount: 222 }) });
    const ok = await probeJellyfin(base, { user: 'demo', password: 'x', deviceId: 'd' });
    expect(ok).toMatchObject({ isJellyfin: true, version: '10.10.3', trackCount: 222, auth: { user: 'demo', token: 't', userId: auth.userId, deviceId: 'd' } });
  });

  test('an unreachable server throws (the caller words it); it is not "not Jellyfin"', async () => {
    globalThis.fetch = (async () => {
      throw new TypeError('Network request failed');
    }) as typeof fetch;
    await expect(probeJellyfin(base, null)).rejects.toThrow('Network request failed');
  });
});

describe('writes', () => {
  test('favourite and un-favourite use the user-scoped routes', async () => {
    const calls = serve({ 'POST /UserFavoriteItems/abc': () => ({}), 'DELETE /UserFavoriteItems/abc': () => ({}) });
    const call = jellyfinClient(base, auth);
    await setFavourite(call, auth.userId, 'abc', true);
    await setFavourite(call, auth.userId, 'abc', false);
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(['POST /UserFavoriteItems/abc', 'DELETE /UserFavoriteItems/abc']);
    expect(calls[0]!.query.get('userId')).toBe(auth.userId);
  });

  test('a server before 10.9 only has the per-user routes: fall back to them', async () => {
    const calls = serve({ [`POST /Users/${auth.userId}/FavoriteItems/abc`]: () => ({}) });
    await setFavourite(jellyfinClient(base, auth), auth.userId, 'abc', true);
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(['POST /UserFavoriteItems/abc', `POST /Users/${auth.userId}/FavoriteItems/abc`]);
  });

  test('a play queued while offline is marked with the time it was played', async () => {
    const calls = serve({ 'POST /UserPlayedItems/abc': () => ({}) });
    await markPlayed(jellyfinClient(base, auth), auth.userId, 'abc', '2026-12-14T10:00:00.000Z');
    expect(calls[0]!.query.get('datePlayed')).toBe('2026-12-14T10:00:00.000Z');
  });

  test('a server error is not swallowed by the fallback', async () => {
    serve({ 'POST /UserFavoriteItems/abc': () => ({ status: 500 }) });
    await expect(setFavourite(jellyfinClient(base, auth), auth.userId, 'abc', true)).rejects.toThrow('HTTP 500');
  });
});
