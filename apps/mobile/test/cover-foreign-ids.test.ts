// After a server switch the app still holds songs, albums and artists of the server it had before (recents, likes,
// playlists, the queue, search history). Their ids mean nothing to the new server: a cover asked for them only 404s
// (the device saw 7 getCoverArt and 10 /artwork 404s after Jellyfin -> Navidrome -> Blednify). `trackArtworkUrl` is the
// one place every cover URL is made, so it says no (null, the tile shows) for an id the saved server can't have.
import { beforeEach, describe, expect, mock, test } from 'bun:test';

import type { AppTrack } from '../src/core/types';

const BASE = 'https://music.example.com';
const JF = { user: 'demo', token: 'jf-token', userId: 'a'.repeat(32), deviceId: 'dev-1' };
const SUB = { user: 'demo', t: 'hash', s: 'salt' };
let jellyfin: typeof JF | null = null;
let subsonic: typeof SUB | null = null;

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
    kv: { getString: () => undefined, set: () => {}, remove: () => {} },
  }));
installMocks();
beforeEach(() => {
  installMocks();
  jellyfin = null;
  subsonic = null;
});

const { trackArtworkUrl } = await import('../src/core/api');
const { coverIdFits } = await import('../src/core/cover-ids');
const { fromApiAlbum, resolveTrack } = await import('../src/core/tracks');

const BLEDNIFY_ID = '0123456789abcdef';
const JELLYFIN_ID = 'f'.repeat(32);
const NAVIDROME_ID = 'Xk3vQ9mZpL2nR8tY5wB7cD';

describe('which server an id can belong to', () => {
  test('Blednify takes its own 16 hex ids, not Jellyfin or Navidrome ones', () => {
    expect(coverIdFits('blednify', BLEDNIFY_ID)).toBe(true);
    expect(coverIdFits('blednify', 'abc123')).toBe(true);
    expect(coverIdFits('blednify', JELLYFIN_ID)).toBe(false);
    expect(coverIdFits('blednify', NAVIDROME_ID)).toBe(false);
    expect(coverIdFits('blednify', `al-${NAVIDROME_ID}_65a1b2c3`)).toBe(false);
  });
  test('Codetta ids (s-/a-/r- and base64url, mix-…) are a Subsonic server\'s, not Blednify\'s; Jellyfin\'s still refuse them', () => {
    for (const id of ['s-Q2hpbGRpc2ggR2FtYmlubyAtIEhlYXJ0YmVhdC5tNGE', 'a-Y2hpbGRpc2ggZ2FtYmlubx9jYW1w', 'r-0L_QvtGI0LvQsNGPINC80L7Qu9C70Lg', 'mix-artist-1']) {
      expect(coverIdFits('subsonic', id)).toBe(true);
      expect(coverIdFits('blednify', id)).toBe(false);
      expect(coverIdFits('jellyfin', id)).toBe(false);
    }
    expect(coverIdFits('blednify', 'sa-ab12')).toBe(true); // not that shape
  });
  test('Navidrome takes neither Blednify nor Jellyfin ids', () => {
    expect(coverIdFits('subsonic', NAVIDROME_ID)).toBe(true);
    expect(coverIdFits('subsonic', `mf-${NAVIDROME_ID}`)).toBe(true);
    expect(coverIdFits('subsonic', BLEDNIFY_ID)).toBe(false);
    expect(coverIdFits('subsonic', JELLYFIN_ID)).toBe(false);
  });
  test('Jellyfin takes only 32 hex ids', () => {
    expect(coverIdFits('jellyfin', JELLYFIN_ID)).toBe(true);
    expect(coverIdFits('jellyfin', BLEDNIFY_ID)).toBe(false);
    expect(coverIdFits('jellyfin', NAVIDROME_ID)).toBe(false);
  });
});

describe('cover URLs after a server switch', () => {
  test('a Blednify server asks for its own ids only', () => {
    expect(trackArtworkUrl(BASE, BLEDNIFY_ID)).toBe(`${BASE}/api/tracks/${BLEDNIFY_ID}/artwork`);
    expect(trackArtworkUrl(BASE, JELLYFIN_ID)).toBeNull();
    expect(trackArtworkUrl(BASE, NAVIDROME_ID)).toBeNull();
  });

  test('Navidrome gets no request for a Jellyfin or Blednify id', () => {
    subsonic = SUB;
    expect(trackArtworkUrl(BASE, NAVIDROME_ID)).toContain('getCoverArt');
    expect(trackArtworkUrl(BASE, JELLYFIN_ID)).toBeNull();
    expect(trackArtworkUrl(BASE, BLEDNIFY_ID)).toBeNull();
  });

  test('Jellyfin gets no request for a Navidrome or Blednify id', () => {
    jellyfin = JF;
    expect(trackArtworkUrl(BASE, JELLYFIN_ID)).toContain(`/Items/${JELLYFIN_ID}/Images/Primary`);
    expect(trackArtworkUrl(BASE, NAVIDROME_ID, 'b'.repeat(32))).toContain(`/Items/${'b'.repeat(32)}/Images/Primary`); // album cover stands in
    expect(trackArtworkUrl(BASE, NAVIDROME_ID, NAVIDROME_ID)).toBeNull();
    expect(trackArtworkUrl(BASE, BLEDNIFY_ID)).toBeNull();
  });

  test('a restored song, album and artist of the old server end up without a cover URL', () => {
    subsonic = SUB;
    const song = {
      key: `r:${JELLYFIN_ID}`, id: JELLYFIN_ID, origin: 'remote', title: 'Old', artist: 'A', album: 'B', albumId: 'b'.repeat(32), artistId: 'c'.repeat(32),
      durationMs: 1, artworkUri: 'flag', streamUri: '', localUri: null,
    } as unknown as AppTrack;
    expect(resolveTrack(song, { base: BASE, downloads: new Map() }).artworkUri).toBeNull();
    const album = fromApiAlbum(
      { id: 'b'.repeat(32), title: 'B', artist: 'A', artistId: 'c', year: null, trackCount: 1, durationMs: 1, artworkTrackId: JELLYFIN_ID } as never,
      BASE,
    );
    expect(album.artworkUri).toBeNull();
  });
});
