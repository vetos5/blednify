// Colors from cover art: extraction from a thumbnail, contrast fitting, the cache, and the player's format line.
import { describe, expect, test } from 'bun:test';

import {
  contrastOf,
  coverKey,
  DARK_INK,
  extractCoverColors,
  fitAccent,
  fitGround,
  LIGHT_INK,
  parseColorCache,
  rememberColors,
  type ColorCache,
} from '../src/core/cover-palette-pure';
import { changeLook, cleanLook, imageTypeOf, parseAlbumLooks, type AlbumLooks } from '../src/core/album-look-pure';
import { qualityLabel } from '../src/ui/components/player/quality-label-pure';

const SIDE = 40;
/** A thumbnail painted by `color(x, y)`. */
function image(color: (x: number, y: number) => [number, number, number, number?]): Uint8Array {
  const data = new Uint8Array(SIDE * SIDE * 4);
  for (let y = 0; y < SIDE; y++) {
    for (let x = 0; x < SIDE; x++) {
      const [r, g, b, a = 255] = color(x, y);
      data.set([r, g, b, a], (y * SIDE + x) * 4);
    }
  }
  return data;
}
const read = (data: Uint8Array) => extractCoverColors(data, SIDE, SIDE)!;
const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

describe('extractCoverColors', () => {
  test('a dark cover with a small red title: the red is the accent', () => {
    const c = read(image((x, y) => (y < 5 && x < 24 ? [220, 40, 50] : [14, 12, 16])));
    expect(c.main).toBe('#0E0C10');
    expect(c.edge).toBe('#0E0C10');
    expect(c.accents[0]).toBe('#DC2832');
  });

  test('a light cover with a blue lower edge: main and edge differ', () => {
    const c = read(image((_, y) => (y < 30 ? [240, 238, 232] : [30, 70, 150])));
    expect(c.main).toBe('#F0EEE8');
    expect(c.edge).toBe('#1E4696');
    expect(c.accents).toEqual(['#1E4696']);
  });

  test('a grey cover has no accent', () => {
    const c = read(image((x) => [60 + x * 3, 60 + x * 3, 60 + x * 3]));
    expect(c.accents).toEqual([]);
    const [r, g, b] = channels(c.main);
    expect(r).toBe(g);
    expect(g).toBe(b);
  });

  test('a many-coloured cover gives a few distinct accents, at most four', () => {
    const hues: [number, number, number][] = [[230, 40, 40], [240, 200, 30], [40, 180, 70], [30, 110, 220], [150, 50, 200], [240, 120, 20]];
    const c = read(image((x) => hues[Math.floor(x / 7) % hues.length]));
    expect(c.accents.length).toBeGreaterThanOrEqual(3);
    expect(c.accents.length).toBeLessThanOrEqual(4);
    expect(new Set(c.accents).size).toBe(c.accents.length);
  });

  test('transparent or short data gives nothing', () => {
    expect(extractCoverColors(image(() => [1, 2, 3, 0]), SIDE, SIDE)).toBeNull();
    expect(extractCoverColors(new Uint8Array(8), SIDE, SIDE)).toBeNull();
    expect(extractCoverColors(new Uint8Array(0), 0, 0)).toBeNull();
  });
});

describe('contrast fitting', () => {
  const samples = ['#000000', '#FFFFFF', '#808080', '#DC3135', '#FFEE00', '#0000FF', '#00FF66', '#FF66CC', '#1A1A40', '#F0E8D8'];

  test('every ground reads: light text on a dark one, dark text on a light one', () => {
    for (const color of samples) {
      expect(contrastOf(fitGround(color), LIGHT_INK)).toBeGreaterThanOrEqual(8);
      expect(contrastOf(fitGround(color, { light: true }), DARK_INK)).toBeGreaterThanOrEqual(10);
    }
  });

  test('every accent stands out from every ground: 4.5 for text, 3 for controls', () => {
    for (const a of samples) {
      for (const g of samples) {
        for (const light of [false, true]) {
          const ground = fitGround(g, { light });
          expect(contrastOf(fitAccent(a, ground), ground)).toBeGreaterThanOrEqual(4.5);
          expect(contrastOf(fitAccent(a, ground, 3), ground)).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });

  test('a color that already reads is left alone', () => {
    expect(fitGround('#101020')).toBe('#101020');
    expect(fitAccent('#FFEE00', '#101010')).toBe('#FFEE00');
  });

  test('not a color falls back to a dark ground', () => {
    expect(contrastOf(fitGround('nonsense'), LIGHT_INK)).toBeGreaterThanOrEqual(8);
  });
});

describe('cover color cache', () => {
  const colors = { main: '#101010', edge: '#202020', accents: ['#FF0000'] };

  test('the key ignores size and login, not the cover', () => {
    expect(coverKey('https://s/api/tracks/ab/artwork?size=64')).toBe('https://s/api/tracks/ab/artwork');
    const nav = (t: string, id: string) => `https://s/rest/getCoverArt?u=me&t=${t}&s=x&v=1.16&c=app&f=json&id=${id}&size=256`;
    expect(coverKey(nav('one', 'al-1'))).toBe(coverKey(nav('two', 'al-1')));
    expect(coverKey(nav('one', 'al-1'))).not.toBe(coverKey(nav('one', 'al-2')));
    expect(coverKey('file:///data/art/a.jpg')).toBe('file:///data/art/a.jpg');
  });

  test('keeps the newest entries up to the cap', () => {
    let cache: ColorCache = [];
    for (const k of ['a', 'b', 'c']) cache = rememberColors(cache, k, colors, 2);
    expect(cache.map(([k]) => k)).toEqual(['b', 'c']);
    expect(rememberColors(cache, 'b', colors, 2).map(([k]) => k)).toEqual(['c', 'b']);
  });

  test('damaged storage is dropped entry by entry', () => {
    expect(parseColorCache(null)).toEqual([]);
    expect(parseColorCache('{')).toEqual([]);
    expect(parseColorCache('{"a":1}')).toEqual([]);
    expect(parseColorCache(JSON.stringify([['a', colors], ['b', { main: 'red' }], [1, colors], ['c', { ...colors, accents: ['x', '#00FF00'] }]]))).toEqual([
      ['a', colors],
      ['c', { ...colors, accents: ['#00FF00'] }],
    ]);
  });
});

describe('custom album looks', () => {
  const a = 'aaaaaaaaaaaa.png';
  const b = 'bbbbbbbbbbbb.jpg';

  test('only whole, safe fields survive', () => {
    expect(cleanLook({ poster: b, logo: a, accent: '#A1B2C3', font: 'serif', extra: 1 })).toEqual({ poster: b, logo: a, accent: '#A1B2C3', font: 'serif' });
    expect(cleanLook({ poster: '../../secret.png', logo: 'x.svg', accent: 'red', font: 'comic' })).toBeNull();
    expect(cleanLook({ accent: 'none' })).toEqual({ accent: 'none' });
    expect(parseAlbumLooks('nope')).toEqual([]);
    expect(parseAlbumLooks(JSON.stringify([['remote:1', { font: 'mono' }], ['remote:2', {}], 5]))).toEqual([['remote:1', { font: 'mono' }]]);
  });

  test('replacing, removing and evicting report the files to delete', () => {
    let looks: AlbumLooks = [];
    ({ looks } = changeLook(looks, 'remote:1', { poster: b }));
    const replaced = changeLook(looks, 'remote:1', { poster: a });
    expect(replaced.dropped).toEqual([b]);
    const removed = changeLook(replaced.looks, 'remote:1', { poster: undefined });
    expect(removed).toEqual({ looks: [], dropped: [a] });
    expect(changeLook(replaced.looks, 'remote:1', null).dropped).toEqual([a]);
    const evicted = changeLook(replaced.looks, 'remote:2', { logo: b }, 1);
    expect(evicted.looks.map(([k]) => k)).toEqual(['remote:2']);
    expect(evicted.dropped).toEqual([a]);
  });

  test('images are told by their first bytes', () => {
    const head = (...b: number[]) => [...b, ...Array(12).fill(0)];
    expect(imageTypeOf(head(0x89, 0x50, 0x4e, 0x47))).toBe('png');
    expect(imageTypeOf(head(0xff, 0xd8, 0xff))).toBe('jpg');
    expect(imageTypeOf(head(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50))).toBe('webp');
    expect(imageTypeOf(head(0x3c, 0x73, 0x76, 0x67))).toBeNull();
    expect(imageTypeOf([0x89, 0x50])).toBeNull();
  });
});

test('the format line says what is played, and when the server made it', () => {
  expect(qualityLabel({ format: 'FLAC', kbps: 900, estimated: false, level: 'lossless' })).toBe('FLAC · Lossless');
  expect(qualityLabel({ format: 'MP3', kbps: 320, estimated: false, level: 'high' })).toBe('MP3 · 320 kbps');
  expect(qualityLabel({ format: 'AAC', kbps: 126, estimated: true, level: 'high' })).toBe('AAC · ≈126 kbps');
  expect(qualityLabel({ format: 'Opus', kbps: 128, estimated: false, level: 'reduced' })).toBe('Converted · Opus 128 kbps');
  expect(qualityLabel({ format: 'Transcoded', kbps: null, estimated: false, level: 'reduced' })).toBe('Converted');
  expect(qualityLabel({ format: 'Ogg', kbps: null, estimated: false, level: 'unknown' })).toBe('Ogg');
});
