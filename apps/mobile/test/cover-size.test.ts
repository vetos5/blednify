// Which cover URL a slot asks for (core/cover-size.ts): native asks the Blednify server's resize buckets by default,
// the web always does, local covers keep their URI on native.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

import { ARTWORK_SIZES, coverUriForWidth, NATIVE_SIZED_COVERS, parseSizedCoversFlag, sizedArtworkUrl } from '../src/core/cover-size';

const BASE = 'https://music.example.com';
const COVER = `${BASE}/api/tracks/abc123/artwork`;
const SUBSONIC = `${BASE}/rest/getCoverArt?id=c1&u=me&t=tok&s=salt&v=1.16.1&c=blednify&f=json`;
const JELLYFIN = `${BASE}/Items/${'a'.repeat(32)}/Images/Primary?ApiKey=tok&api_key=tok`;
const native = (ratio: number, nativeSized = true) => ({ web: false, ratio, nativeSized });
const web = (ratio = 1) => ({ web: true, ratio });
const size = (uri: string) => /[?&]size=(\d+)/.exec(uri)?.[1];

describe('the sized-covers build flag', () => {
  test('is on unless the build says off', () => {
    expect(parseSizedCoversFlag(undefined)).toBe(true);
    expect(parseSizedCoversFlag('')).toBe(true);
    expect(parseSizedCoversFlag('1')).toBe(true);
    for (const off of ['0', 'false', 'FALSE', 'off', ' 0 ']) expect(parseSizedCoversFlag(off)).toBe(false);
    expect(NATIVE_SIZED_COVERS).toBe(true); // the test environment sets nothing
  });
});

describe('native', () => {
  test('a list row asks for the bucket that stays sharp at the screen density', () => {
    expect(size(coverUriForWidth(COVER, 48, native(3)))).toBe('256'); // 144 px
    expect(size(coverUriForWidth(COVER, 48, native(2)))).toBe('128'); // 96 px
    expect(size(coverUriForWidth(COVER, 44, native(2.625)))).toBe('128'); // 116 px
    expect(size(coverUriForWidth(COVER, 56, native(3.5)))).toBe('256'); // 196 px
    expect(size(coverUriForWidth(COVER, 20, native(2)))).toBe('64');
  });

  test('cards and the full-size player ask for a large bucket', () => {
    expect(size(coverUriForWidth(COVER, 170, native(3)))).toBe('512'); // 510 px
    expect(size(coverUriForWidth(COVER, 342, native(3)))).toBe('1024'); // 1026 px: the largest bucket, not an upscale
    expect(size(coverUriForWidth(COVER, 600, native(3)))).toBe('1024');
  });

  test('never a bucket smaller than the pixels the slot needs (up to the largest bucket)', () => {
    for (const ratio of [1, 1.5, 2, 2.625, 3, 3.5])
      for (let w = 16; w <= 400; w += 4) {
        const asked = Number(size(coverUriForWidth(COVER, w, native(ratio))));
        expect(ARTWORK_SIZES as readonly number[]).toContain(asked);
        expect(asked).toBeGreaterThanOrEqual(Math.min(Math.ceil(w * ratio), 1024));
      }
  });

  test('an unknown slot size keeps the original', () => {
    expect(coverUriForWidth(COVER, undefined, native(3))).toBe(COVER);
    expect(coverUriForWidth(COVER, 0, native(3))).toBe(COVER);
  });

  test('the flag off keeps the original everywhere', () => {
    expect(coverUriForWidth(COVER, 48, native(3, false))).toBe(COVER);
  });

  test('local files and downloaded covers keep their URI', () => {
    for (const uri of ['file:///data/user/0/app/files/dl/a.jpg', '/data/user/0/app/files/a.jpg', 'content://media/external/images/1'])
      expect(coverUriForWidth(uri, 48, native(3))).toBe(uri);
  });

  test('Subsonic covers (Navidrome, Codetta) are sized on native too, once, with the login kept; the flag turns it off', () => {
    expect(coverUriForWidth(SUBSONIC, 48, native(3))).toBe(`${SUBSONIC}&size=256`);
    expect(coverUriForWidth(SUBSONIC, 48, native(3, false))).toBe(SUBSONIC);
    expect(coverUriForWidth(`${SUBSONIC}&size=64`, 48, native(3))).toBe(`${SUBSONIC}&size=64`);
    expect(coverUriForWidth(SUBSONIC, undefined, native(3))).toBe(SUBSONIC);
  });

  test('a page backdrop (blurred, 256 px) gets the 256 bucket, not the original, for every server kind', () => {
    const backdrop = { web: false, ratio: 1 };
    expect(coverUriForWidth(SUBSONIC, 256, backdrop)).toBe(`${SUBSONIC}&size=256`);
    expect(coverUriForWidth(COVER, 256, backdrop)).toBe(`${COVER}?size=256`);
    expect(coverUriForWidth('file:///data/cover.jpg', 256, backdrop)).toBe('file:///data/cover.jpg');
  });

  test('an already sized URL and other server endpoints are not touched', () => {
    const sized = `${COVER}?size=512`;
    expect(coverUriForWidth(sized, 48, native(3))).toBe(sized);
    expect(coverUriForWidth(`${BASE}/api/albums/x/artwork`, 48, native(3))).toBe(`${BASE}/api/albums/x/artwork`);
  });
});

describe('web', () => {
  test('asks for a bucket for Blednify and Subsonic covers, as before', () => {
    expect(size(coverUriForWidth(COVER, 48, web(2)))).toBe('128');
    expect(coverUriForWidth(SUBSONIC, 48, web(2))).toBe(`${SUBSONIC}&size=128`);
  });

  test('asks a Jellyfin server for maxWidth (it scales and caches covers itself)', () => {
    expect(coverUriForWidth(JELLYFIN, 48, web(2))).toBe(`${JELLYFIN}&maxWidth=128`);
  });

  test('keeps local files and an unknown size', () => {
    expect(coverUriForWidth('blob:https://x/1', 48, web(2))).toBe('blob:https://x/1');
    expect(coverUriForWidth(COVER, undefined, web(2))).toBe(COVER);
  });
});

describe('the buckets match the server', () => {
  test('ARTWORK_SIZES is the list in apps/server/src/artwork.ts', () => {
    const src = readFileSync(new URL('../../server/src/artwork.ts', import.meta.url), 'utf8');
    const buckets = /SIZE_BUCKETS = \[([\d,\s]+)\]/.exec(src)?.[1]?.split(',').map((n) => Number(n.trim()));
    expect(buckets).toEqual([...ARTWORK_SIZES]);
  });

  test('Jellyfin covers: sized on native too, once, with the token kept', () => {
    expect(coverUriForWidth(JELLYFIN, 48, native(3))).toBe(`${JELLYFIN}&maxWidth=256`);
    expect(coverUriForWidth(JELLYFIN, 48, native(3, false))).toBe(JELLYFIN);
    expect(sizedArtworkUrl(`${JELLYFIN}&maxWidth=64`, 500)).toBe(`${JELLYFIN}&maxWidth=64`);
    expect(sizedArtworkUrl(JELLYFIN, 512)).toBe(`${JELLYFIN}&maxWidth=512`);
    // The same helper makes a download's 512 px cover: a Subsonic URL already has a query, so it is `&`, not a second `?`.
    expect(sizedArtworkUrl(SUBSONIC, 512)).toBe(`${SUBSONIC}&size=512`);
  });

  test('a Blednify cover gets one query parameter; Auto asks the same way', () => {
    expect(sizedArtworkUrl(COVER, 200)).toBe(`${COVER}?size=256`);
    expect(sizedArtworkUrl(`${COVER}?size=256`, 200)).toBe(`${COVER}?size=256`);
  });
});
