/**
 * Colors from cover art: what a small thumbnail is made of, and those colors bent until text and controls read on them.
 * Pure (no React, no React Native); the sampling lives in cover-sample(.web).ts and the cache in cover-colors.ts.
 */

/** What a cover is made of, all `#RRGGBB`. */
export type CoverColors = {
  /** The color covering the most of it. */
  main: string;
  /** The color of its bottom edge: what art that melts into a page melts into. */
  edge: string;
  /** Vivid colors, most prominent first; empty for a grey or black-and-white cover. */
  accents: string[];
};

/** Text of the dark and the light palettes (see ui/theme): what the fitted grounds are measured against. */
export const LIGHT_INK = '#F5F5F7';
export const DARK_INK = '#111114';

type RGB = [number, number, number];

const HEX = /^#[0-9A-F]{6}$/;
const rgbOf = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
const hexOf = (c: RGB) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`.toUpperCase();

const linear = (v: number) => {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const luminance = ([r, g, b]: RGB) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);

/** WCAG contrast of two `#RRGGBB` colors. */
export function contrastOf(a: string, b: string): number {
  const x = luminance(rgbOf(a));
  const y = luminance(rgbOf(b));
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** OKLab: distances there match what the eye calls "a different color". */
function oklab([r, g, b]: RGB): RGB {
  const lr = linear(r);
  const lg = linear(g);
  const lb = linear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

type Cluster = { n: number; sum: RGB; lab: RGB };

const distance = (a: RGB, b: RGB) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const mean = (c: Cluster): RGB => [c.sum[0] / c.n, c.sum[1] / c.n, c.sum[2] / c.n];

/** Similar colors of rows `[from, height)` gathered into a few clusters, the largest first. */
function clustersOf(data: ArrayLike<number>, width: number, height: number, from: number): Cluster[] {
  // 4 bits a channel first: a thumbnail has far fewer distinct bins than pixels.
  const bins = new Map<number, { n: number; sum: RGB }>();
  for (let i = from * width; i < width * height; i++) {
    const at = i * 4;
    if (data[at + 3] < 128) continue;
    const r = data[at];
    const g = data[at + 1];
    const b = data[at + 2];
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bin = bins.get(key);
    if (bin) {
      bin.n++;
      bin.sum[0] += r;
      bin.sum[1] += g;
      bin.sum[2] += b;
    } else bins.set(key, { n: 1, sum: [r, g, b] });
  }
  const clusters: Cluster[] = [];
  for (const bin of [...bins.values()].sort((a, b) => b.n - a.n)) {
    const lab = oklab([bin.sum[0] / bin.n, bin.sum[1] / bin.n, bin.sum[2] / bin.n]);
    const near = clusters.find((c) => distance(c.lab, lab) < 0.09);
    if (near) {
      near.n += bin.n;
      near.sum = [near.sum[0] + bin.sum[0], near.sum[1] + bin.sum[1], near.sum[2] + bin.sum[2]];
    } else clusters.push({ n: bin.n, sum: [...bin.sum], lab });
  }
  return clusters.sort((a, b) => b.n - a.n);
}

/** The colors of an RGBA thumbnail; null when there is nothing to read (empty, or fully transparent). */
export function extractCoverColors(data: ArrayLike<number>, width: number, height: number): CoverColors | null {
  if (width <= 0 || height <= 0 || data.length < width * height * 4) return null;
  const all = clustersOf(data, width, height, 0);
  if (!all.length) return null;
  const total = all.reduce((n, c) => n + c.n, 0);
  const main = hexOf(mean(all[0]));
  const bottom = clustersOf(data, width, height, Math.floor(height * 0.78));
  const vivid = all
    .map((c) => ({ c, chroma: Math.hypot(c.lab[1], c.lab[2]) }))
    // A few stray pixels or a near-grey are not an accent.
    .filter(({ c, chroma }) => chroma > 0.07 && c.n >= total * 0.008 && c.lab[0] > 0.3)
    .sort((a, b) => b.chroma * (b.c.n / total) ** 0.35 - a.chroma * (a.c.n / total) ** 0.35);
  const picked: Cluster[] = [];
  for (const { c } of vivid) {
    if (picked.length < 4 && picked.every((p) => distance(p.lab, c.lab) > 0.14)) picked.push(c);
  }
  return { main, edge: bottom.length ? hexOf(mean(bottom[0])) : main, accents: picked.map((c) => hexOf(mean(c))) };
}

/** `from` moved towards `to` by the smallest step (2% at a time) at which `ok` holds. */
function moveUntil(from: string, to: RGB, ok: (hex: string) => boolean): string {
  const a = rgbOf(from);
  for (let i = 0; i <= 50; i++) {
    const t = i / 50;
    const hex = hexOf([a[0] + (to[0] - a[0]) * t, a[1] + (to[1] - a[1]) * t, a[2] + (to[2] - a[2]) * t]);
    if (ok(hex)) return hex;
  }
  return hexOf(to);
}

/**
 * A page color made of `color`: darkened until light text reads on it at `ratio`:1, or (`light`) washed out until dark
 * text does. Mixing with black or white keeps the hue.
 */
export function fitGround(color: string, { light = false, ratio = light ? 10 : 8 }: { light?: boolean; ratio?: number } = {}): string {
  const base = HEX.test(color) ? color : '#202024';
  const ink = light ? DARK_INK : LIGHT_INK;
  return moveUntil(base, light ? [255, 255, 255] : [0, 0, 0], (c) => contrastOf(c, ink) >= ratio);
}

/** `accent` lightened (on a dark ground) or darkened until it stands out from `ground` at `ratio`:1. */
export function fitAccent(accent: string, ground: string, ratio = 4.5): string {
  const towards: RGB = contrastOf(ground, LIGHT_INK) >= contrastOf(ground, DARK_INK) ? [255, 255, 255] : [0, 0, 0];
  return moveUntil(accent, towards, (c) => contrastOf(c, ground) >= ratio);
}

// --- Cache ---------------------------------------------------------------------------------------

export const MAX_CACHED_COVERS = 250;

/**
 * What identifies a cover, whatever size or login it is asked with: the URL without the parameters that carry the size
 * or the session (Subsonic signs every URL; its cover id stays in `id`). A file URI is its own id.
 */
export function coverKey(uri: string): string {
  const q = uri.indexOf('?');
  if (q < 0) return uri;
  const kept = uri
    .slice(q + 1)
    .split('&')
    .filter((p) => !/^(u|t|s|p|v|c|f|size|maxWidth|maxHeight|quality|api_key|apikey|token)=/i.test(p));
  return kept.length ? `${uri.slice(0, q)}?${kept.join('&')}` : uri.slice(0, q);
}

export type ColorCache = [string, CoverColors][];

function cleanColors(v: unknown): CoverColors | null {
  if (!v || typeof v !== 'object') return null;
  const c = v as Record<string, unknown>;
  const hex = (x: unknown): x is string => typeof x === 'string' && HEX.test(x);
  if (!hex(c.main) || !hex(c.edge) || !Array.isArray(c.accents)) return null;
  return { main: c.main, edge: c.edge, accents: c.accents.filter(hex).slice(0, 4) };
}

/** What storage held, keeping only entries that are whole. */
export function parseColorCache(raw: string | null | undefined): ColorCache {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    const out: ColorCache = [];
    for (const item of data) {
      if (!Array.isArray(item) || typeof item[0] !== 'string') continue;
      const colors = cleanColors(item[1]);
      if (colors) out.push([item[0], colors]);
    }
    return out.slice(-MAX_CACHED_COVERS);
  } catch {
    return [];
  }
}

/** `cache` with `key` newest; the oldest entries go past the cap. */
export function rememberColors(cache: ColorCache, key: string, colors: CoverColors, cap = MAX_CACHED_COVERS): ColorCache {
  return [...cache.filter(([k]) => k !== key), [key, colors] as [string, CoverColors]].slice(-cap);
}
