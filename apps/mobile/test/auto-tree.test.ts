// Android Auto's browse tree (core/auto-tree.ts): node ids, tabs, lazy folders, cover URIs, request parsing.
// Device modules are stubbed like in test/queue-rows.test.ts.
import { describe, expect, mock, test } from 'bun:test';

import type { AppTrack } from '../src/core/types';

const BASE = 'https://music.example.com';
let subsonic: { user: string; t: string; s: string } | null = null;
mock.module('../src/core/settings', () => ({
  getServerBase: () => BASE,
  getSubsonic: () => subsonic,
  getJellyfin: () => null,
  isBlednifyServer: () => !subsonic,
  remoteUserOf: () => '',
  getJellyfinDeviceId: () => 'test-device',
  useServerBase: () => BASE,
  normalizeServerUrl: (u: string) => u,
  settingsStore: { getState: () => ({ serverUrl: BASE, accessToken: '' }), subscribe: () => () => {} },
  kv: { getString: () => undefined, set: () => {}, remove: () => {} },
}));
const libState = { ready: true, liked: new Set<string>(), downloads: new Map<string, { file: string; art: string | null }>() };
mock.module('../src/core/lib-index', () => ({ libIndex: { getState: () => libState, setState: () => {}, subscribe: () => () => {} } }));
mock.module('../src/core/paths', () => ({
  absUri: (rel: string | null) => (rel ? `file:///docs/${rel}` : null),
  relUri: (abs: string | null) => (abs ? abs.replace('file:///docs/', '') : null),
}));

const T = await import('../src/core/auto-tree');

const track = (id: string, over: Partial<AppTrack> = {}): AppTrack => ({
  key: `r:${id}`,
  id,
  origin: 'remote',
  title: `Song ${id}`,
  artist: 'Artist',
  album: 'Album',
  albumId: 'al1',
  artistId: 'ar1',
  durationMs: 1000,
  trackNumber: null,
  discNumber: null,
  year: null,
  genre: null,
  mimeType: 'audio/mpeg',
  sizeBytes: 1,
  artworkUri: `${BASE}/api/tracks/${id}/artwork`,
  streamUri: `${BASE}/api/tracks/${id}/stream`,
  localUri: null,
  addedAt: '2026-01-01',
  ...over,
});

describe('list ids', () => {
  test('album and artist ids split into kind, origin and id (ids may hold colons)', () => {
    expect(T.parseEntityList('album:remote:abc')).toEqual({ kind: 'album', origin: 'remote', id: 'abc' });
    expect(T.parseEntityList('artist:local:l:9f3a')).toEqual({ kind: 'artist', origin: 'local', id: 'l:9f3a' });
    expect(T.parseEntityList(T.albumList('local', 'l:x:y'))).toEqual({ kind: 'album', origin: 'local', id: 'l:x:y' });
    for (const bad of ['', 'album:', 'album:remote:', 'album:cloud:1', 'playlist:remote:1', 'pl:1', 'liked']) expect(T.parseEntityList(bad)).toBeNull();
  });

  test('a play id splits at the LAST bar, so a search list may contain bars', () => {
    expect(T.splitPlayId('liked|r:abc')).toEqual({ list: 'liked', key: 'r:abc' });
    expect(T.splitPlayId('?a|b|r:abc')).toEqual({ list: '?a|b', key: 'r:abc' });
    expect(T.splitPlayId(`album:remote:1|${T.SHUFFLE}`)).toEqual({ list: 'album:remote:1', key: T.SHUFFLE });
    expect(T.splitPlayId('nobar')).toBeNull();
    expect(T.splitPlayId('|r:abc')).toBeNull();
  });

  test('list id builders match what loadTracks routes on', () => {
    expect(T.playlistList('7')).toBe('pl:7');
    expect(T.mixList('on-repeat')).toBe('mix:on-repeat');
    expect(T.serverPlaylistList('s1')).toBe('spl:s1');
    expect(T.TABS).toEqual({ home: 'tab:home', library: 'tab:library', albums: 'tab:albums', artists: 'tab:artists' });
  });
});

describe('track nodes', () => {
  test('rows carry the list in their id, the artist as subtitle, and a sized cover', () => {
    const [n] = T.trackNodes('liked', [track('a')], false);
    expect(n).toEqual({ id: 'liked|r:a', title: 'Song a', sub: 'Artist', art: `${BASE}/api/tracks/a/artwork?size=256`, group: undefined });
  });

  test('"Shuffle all" is added first for a list of two or more, with the first cover, and never for one song', () => {
    const many = T.trackNodes('liked', [track('a'), track('b')], true);
    expect(many.map((n) => n.id)).toEqual([`liked|${T.SHUFFLE}`, 'liked|r:a', 'liked|r:b']);
    expect(many[0]).toMatchObject({ title: 'Shuffle all', play: true, art: many[1]!.art });
    expect(T.trackNodes('liked', [track('a')], true)).toHaveLength(1);
    expect(T.trackNodes('liked', [track('a'), track('b')], false)).toHaveLength(2);
    expect(T.trackNodes('liked', [], true)).toEqual([]);
  });

  test('duplicates collapse, the list is capped, and the group is passed on', () => {
    const dupes = T.trackNodes('recent', [track('a'), track('a'), track('b')], false, 'Recently played');
    expect(dupes.map((n) => n.id)).toEqual(['recent|r:a', 'recent|r:b']);
    expect(dupes.every((n) => n.group === 'Recently played')).toBe(true);
    const lots = Array.from({ length: T.LIST_CAP + 50 }, (_, i) => track(`t${i}`));
    expect(T.trackNodes('liked', lots, false)).toHaveLength(T.LIST_CAP);
    expect(T.trackNodes('liked', lots, true)).toHaveLength(T.LIST_CAP + 1);
  });

  test('a downloaded song shows its saved cover as a file URI', () => {
    libState.downloads.set('r:d', { file: 'dl/d.mp3', art: 'dl/d.jpg' });
    const [n] = T.trackNodes('offline', [track('d')], false);
    libState.downloads.clear();
    expect(n!.art).toBe('file:///docs/dl/d.jpg');
  });

  test('a song without a cover has none', () => {
    const [n] = T.trackNodes('liked', [track('a', { artworkUri: null })], false);
    expect(n!.art).toBeUndefined();
  });
});

describe('covers', () => {
  test('server covers are asked at the car size; other URIs pass through', () => {
    expect(T.art(`${BASE}/api/tracks/a/artwork`)).toBe(`${BASE}/api/tracks/a/artwork?size=256`);
    expect(T.art('file:///docs/x.jpg')).toBe('file:///docs/x.jpg');
    expect(T.art(null)).toBeUndefined();
    expect(T.art('')).toBeUndefined();
  });

  test('a Subsonic cover URL gets the size parameter once', () => {
    const url = `${BASE}/rest/getCoverArt?id=c1&u=me&t=tok&s=salt&v=1.16.1&c=blednify&f=json`;
    const sized = T.art(url)!;
    expect(sized.endsWith('&size=256')).toBe(true);
    expect(T.art(sized)).toBe(sized);
  });

  test('coverOf is the first song that has one', () => {
    expect(T.coverOf([track('a', { artworkUri: null }), track('b')])).toBe(`${BASE}/api/tracks/b/artwork?size=256`);
    expect(T.coverOf([])).toBeUndefined();
  });
});

describe('lazy folders', () => {
  test('albums and artists are lazy folders with entity ids', () => {
    const album = {
      id: 'al1', origin: 'remote' as const, title: 'Album', artist: 'Artist', artistId: 'ar1', year: 2020, trackCount: 3, durationMs: 1, artworkUri: `${BASE}/api/tracks/a/artwork`,
    };
    expect(T.albumNode(album, 'Jump back in')).toEqual({
      id: 'album:remote:al1', title: 'Album', sub: 'Artist', art: `${BASE}/api/tracks/a/artwork?size=256`, lazy: true, kind: 'album', group: 'Jump back in',
    });
    const artist = { id: 'ar1', origin: 'local' as const, name: 'Artist', albumCount: 1, trackCount: 1, artworkUri: null };
    expect(T.artistNode(artist)).toEqual({ id: 'artist:local:ar1', title: 'Artist', art: undefined, lazy: true, kind: 'artist' });
  });

  test('a server playlist is a lazy folder grouped "On your server", with a singular count', () => {
    const p = { id: 'p1', name: 'Road trip', trackCount: 1, artworkTrackId: 'c9' };
    expect(T.serverPlaylistNode(p as never, BASE)).toMatchObject({
      id: 'spl:p1', title: 'Road trip', sub: '1 song', lazy: true, kind: 'playlist', group: 'On your server', art: `${BASE}/api/tracks/c9/artwork?size=256`,
    });
    expect(T.serverPlaylistNode({ ...p, trackCount: 12, artworkTrackId: null } as never, BASE)).toMatchObject({ sub: '12 songs', art: undefined });
  });

  test('a Subsonic playlist cover is the server cover URL', () => {
    subsonic = { user: 'me', t: 'tok', s: 'salt' };
    const n = T.serverPlaylistNode({ id: 'p1', name: 'x', trackCount: 2, artworkTrackId: 'c9' } as never, BASE);
    subsonic = null;
    expect(n.art).toContain('/rest/getCoverArt');
    expect(n.art).toContain('size=256');
  });
});

describe('recent albums', () => {
  test('one tile per album, most recent first, skipping songs without an album, up to the limit', () => {
    const recents = [
      track('1', { albumId: 'x', album: 'X' }),
      track('2', { albumId: 'x', album: 'X' }),
      track('3', { albumId: '', album: '' }),
      track('4', { albumId: 'y', album: 'Y' }),
      track('5', { albumId: 'z', album: 'Z' }),
    ];
    expect(T.recentAlbums(recents, 10).map((a) => a.id)).toEqual(['x', 'y', 'z']);
    expect(T.recentAlbums(recents, 2).map((a) => a.id)).toEqual(['x', 'y']);
  });

  test('given the saved server, an album it can\'t open (a downloaded song of the old server) is left out; the phone\'s own files stay', () => {
    const jf = 'a'.repeat(32);
    const nav = 'AbCdEfGhIjKlMnOpQrStUv'; // 22 letters and digits
    const recents = [
      track('1', { albumId: jf, album: 'Jellyfin album' }),
      track('2', { albumId: nav, album: 'Navidrome album' }),
      track('3', { albumId: 'abc123', album: 'Own file', origin: 'local' }),
      track('4', { albumId: '0123456789abcdef', album: 'Blednify album' }),
    ];
    expect(T.recentAlbums(recents, 10, 'subsonic').map((a) => a.title)).toEqual(['Navidrome album', 'Own file']);
    expect(T.recentAlbums(recents, 10, 'jellyfin').map((a) => a.title)).toEqual(['Jellyfin album', 'Own file']);
    expect(T.recentAlbums(recents, 10, 'blednify').map((a) => a.title)).toEqual(['Own file', 'Blednify album']);
    expect(T.recentAlbums(recents, 10).map((a) => a.title)).toHaveLength(4); // no server given: unfiltered
    // The limit counts the tiles that stay.
    expect(T.recentAlbums(recents, 1, 'subsonic').map((a) => a.title)).toEqual(['Navidrome album']);
  });

  test('between two Subsonic logins a stamped song\'s album is the other login\'s tile, not this one\'s', () => {
    const nav = 'AbCdEfGhIjKlMnOpQrStUv';
    const recents = [
      track('1', { albumId: nav, album: 'Mine', srv: 'login-a' }),
      track('2', { albumId: 's-QWxidW0', album: 'Other server\'s', srv: 'login-b' }),
      track('3', { albumId: nav + 'x', album: 'Before stamps' }),
    ];
    expect(T.recentAlbums(recents, 10, 'subsonic', 'login-a').map((a) => a.title)).toEqual(['Mine', 'Before stamps']); // no stamp: judged by its id, as before
    expect(T.recentAlbums(recents, 10, 'subsonic', 'login-b').map((a) => a.title)).toEqual(["Other server's", 'Before stamps']);
  });

  test('the same album id from two origins is two tiles', () => {
    const out = T.recentAlbums([track('1', { albumId: 'a' }), track('2', { albumId: 'a', origin: 'local' })], 5);
    expect(out.map((a) => a.origin)).toEqual(['remote', 'local']);
  });
});

describe('request parsing and ordering', () => {
  test('like requests: 1 likes, 0 unlikes, anything else is refused', () => {
    expect(T.parseLikeRequest('1r:abc')).toEqual({ liked: true, key: 'r:abc' });
    expect(T.parseLikeRequest('0l:9')).toEqual({ liked: false, key: 'l:9' });
    for (const bad of ['', '1', '0', 'xr:abc', 'r:abc']) expect(T.parseLikeRequest(bad)).toBeNull();
  });

  test('album songs sort by disc, then track number; the input is not mutated', () => {
    const input = [
      track('c', { discNumber: 2, trackNumber: 1 }),
      track('b', { discNumber: 1, trackNumber: 2 }),
      track('a', { discNumber: 1, trackNumber: 1 }),
      track('n', {}),
    ];
    expect(T.sortAlbumTracks(input).map((t) => t.id)).toEqual(['n', 'a', 'b', 'c']);
    expect(input.map((t) => t.id)).toEqual(['c', 'b', 'a', 'n']);
  });

  test('names sort ignoring case and accents (Á and a tie, so they keep their order), without mutating the input', () => {
    const input = ['b', 'Á', 'C', 'a', 'é'];
    expect(T.byName(input, (s) => s)).toEqual(['Á', 'a', 'b', 'C', 'é']);
    expect(input).toEqual(['b', 'Á', 'C', 'a', 'é']);
  });
});

describe('tree payload', () => {
  const tree = [{ id: 'tab:home', title: 'Home' }];
  test('a Blednify server hands native the listen token as a cover header for that host', () => {
    expect(JSON.parse(T.treePayloadJson(tree, BASE, 'secret', false))).toEqual({ tree, auth: 'Bearer secret', authBase: BASE });
  });
  test('no header without a token, without a server, or on Subsonic/Jellyfin without a URL login', () => {
    for (const [base, token, sub] of [[BASE, '', false], ['', 'secret', false], [BASE, 'secret', true]] as const)
      expect(JSON.parse(T.treePayloadJson(tree, base, token, sub))).toEqual({ tree });
  });
  test('a Navidrome / Jellyfin login travels once, as a query for native to append, never inside the cover URLs', () => {
    const json = T.treePayloadJson(tree, BASE, '', true, 'u=demo&t=hash&s=salt');
    expect(JSON.parse(json)).toEqual({ tree, auth: '?u=demo&t=hash&s=salt', authBase: BASE });
    expect(T.treePayloadJson(tree, '', '', true, 'u=demo')).not.toContain('demo');
  });
  test('covers published to the car carry no login (Navidrome and Jellyfin)', () => {
    expect(T.art(`${BASE}/rest/getCoverArt.view?id=al-1&u=demo&t=hash&s=salt&v=1.16.1&c=Blednify`)).not.toMatch(/[?&](u|t|s)=/);
    expect(T.art(`${BASE}/Items/${'a'.repeat(32)}/Images/Primary?ApiKey=tok&api_key=tok`)).not.toMatch(/ApiKey|api_key|tok/);
    expect(T.art(`${BASE}/Items/${'a'.repeat(32)}/Images/Primary?ApiKey=tok&api_key=tok`)).toContain('maxWidth=256');
    expect(T.art('file:///docs/art/x.jpg')).toBe('file:///docs/art/x.jpg');
  });
});

describe('answers to the car for lazy folders', () => {
  const nodes = T.trackNodes('new', [track('a'), track('b')], true);
  test('a real answer carries the parent and the items, nothing that native would not keep', () => {
    expect(JSON.parse(T.browseAnswerJson('new', nodes))).toEqual({ parent: 'new', items: nodes });
    expect(T.browseAnswerJson('new', nodes)).not.toContain('Bearer');
  });
  test('a partial answer is marked transient so native never saves it over the last real list', () => {
    expect(JSON.parse(T.browseAnswerJson('tab:albums', nodes, true))).toEqual({ parent: 'tab:albums', items: nodes, transient: true });
    expect(JSON.parse(T.browseAnswerJson('?love', [], true)).transient).toBe(true);
  });
  test('the stand-in for an unreachable folder plays the downloads and is a song, not a folder', () => {
    const [n, ...rest] = T.offlineFallbackNodes();
    expect(rest).toEqual([]);
    expect(n).toMatchObject({ id: `offline${T.SEP}${T.SHUFFLE}`, play: true });
    expect(n?.kids).toBeUndefined();
    expect(n?.lazy).toBeUndefined();
  });
});
