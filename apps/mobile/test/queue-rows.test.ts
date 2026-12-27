// The saved play queue: round trip of the compact rows. Device modules are stubbed.
import { describe, expect, mock, test } from 'bun:test';

const BASE = 'https://music.example.com';
mock.module('../src/core/settings', () => ({
  getServerBase: () => BASE,
  getSubsonic: () => null,
  getJellyfin: () => null,
  isBlednifyServer: () => true,
  remoteUserOf: () => '',
  getJellyfinDeviceId: () => 'test-device',
  useServerBase: () => BASE,
  normalizeServerUrl: (u: string) => u,
  settingsStore: { getState: () => ({ serverUrl: BASE, accessToken: '' }), subscribe: () => () => {} },
  kv: { getString: () => undefined, set: () => {}, remove: () => {} },
}));
mock.module('../src/core/lib-index', () => {
  const state = { ready: true, liked: new Set(), downloads: new Map() };
  return { libIndex: { getState: () => state, setState: () => {}, subscribe: () => () => {} } };
});
mock.module('../src/core/paths', () => ({
  absUri: (rel: string | null) => (rel ? `file:///docs/${rel}` : null),
  relUri: (abs: string | null) => (abs ? abs.replace('file:///docs/', '') : null),
}));
mock.module('../src/core/auth', () => ({ authHeadersFor: () => ({}) }));

const { fromRow: fromRowRaw, toRow } = await import('../src/core/player/queue-rows');

// The rebuilt stream URL carries the quality in force (`?kbps=`), which follows the test host's network and settings
// (CI reads as mobile data). That choice is tested in stream-quality tests; here only the rebuild from the id counts.
const fromRow = (r: unknown, base: string) => {
  const t = fromRowRaw(r, { base, downloads: new Map() });
  return t ? { ...t, streamUri: t.streamUri.replace(/\?kbps=\d+$/, '') } : t;
};

const remote = {
  key: 'r:abc123',
  id: 'abc123',
  origin: 'remote' as const,
  title: 'Halo',
  artist: 'Beyoncé',
  album: 'I Am',
  albumId: 'al1',
  artistId: 'ar1',
  durationMs: 261000,
  trackNumber: 1,
  discNumber: null,
  year: 2008,
  genre: 'Pop',
  mimeType: 'audio/flac',
  sizeBytes: 31_000_000,
  artworkUri: `${BASE}/api/tracks/abc123/artwork`,
  streamUri: `${BASE}/api/tracks/abc123/stream`,
  localUri: null,
  addedAt: '2026-01-01T00:00:00.000Z',
  edited: true,
  bitrate: 950,
  codec: 'FLAC',
  sampleRate: 44100,
  bitDepth: 16,
  lossless: true,
};

const { fromApiTrack, resolveTrack } = await import('../src/core/tracks');

describe('queue rows', () => {
  test('composer, channels and Atmos survive a restart', () => {
    const t = { ...remote, composer: 'Ennio Morricone', channels: 6, immersive: 'atmos' as const };
    expect(fromRow(JSON.parse(JSON.stringify(toRow(t))), BASE)).toMatchObject({ composer: 'Ennio Morricone', channels: 6, immersive: 'atmos' });
  });

  test('catalog and saved rows pick the same files and covers as a later download refresh', () => {
    for (const art of [null, 'art/cover.jpg']) {
      const downloads = new Map([[remote.key, { file: 'music/song.flac', art, size: 42 }]]);
      const ctx = { base: BASE, downloads };
      const expected = resolveTrack(remote, ctx);
      expect(fromRowRaw(toRow(remote), ctx)).toEqual(expected);
      const api = { ...remote, hasArtwork: true };
      expect(fromApiTrack(api, BASE, downloads)).toEqual(resolveTrack(fromApiTrack(api, BASE), ctx));
    }
  });

  test('a queue restored without a server never exposes a placeholder as a URL', () => {
    const t = fromRowRaw(toRow(remote), { base: '', downloads: new Map() });
    expect(t?.artworkUri).toBeNull();
    expect(t?.streamUri).toBe('');
  });

  test('a server track survives the round trip (URIs rebuilt from the id)', () => {
    const back = fromRow(JSON.parse(JSON.stringify(toRow(remote))), BASE);
    expect(back).toEqual(remote);
  });

  test('ReplayGain tags survive, so a restored queue normalises offline; copies without any stay "not asked yet"', () => {
    const tagged = { ...remote, rgTrackGain: -6.5, rgTrackPeak: 0.98, rgAlbumGain: null, rgAlbumPeak: null };
    expect(fromRow(JSON.parse(JSON.stringify(toRow(tagged))), BASE)).toEqual(tagged);
    expect(fromRow(JSON.parse(JSON.stringify(toRow(remote))), BASE)?.rgTrackGain).toBeUndefined();
  });

  test('the Subsonic login a song came from survives (so a queue of another login can be told apart); none stays none', () => {
    const stamped = { ...remote, srv: 'login-a' };
    expect(fromRow(JSON.parse(JSON.stringify(toRow(stamped))), BASE)).toEqual(stamped);
    expect(fromRow(JSON.parse(JSON.stringify(toRow(remote))), BASE)?.srv).toBeUndefined();
  });

  test('rows that are not rows are dropped, not crashed on', () => {
    for (const r of [null, 5, 'x', [], [1], ['x:bad'], ['zz:abc']]) expect(fromRow(r, BASE)).toBeNull();
  });
});
