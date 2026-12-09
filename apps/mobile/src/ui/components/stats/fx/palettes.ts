/**
 * Band palettes for the Wrapped textures. Order: the hottest band (a ribbon's core, a ring's crest) first, the outer
 * glow last; past the core the bands mirror back outward, like a thermal camera's contour lines.
 */
export type FxPalette = readonly string[];

export const FX_PALETTES: { thermal: FxPalette; aurora: FxPalette; ember: FxPalette; violet: FxPalette; lime: FxPalette } = {
  /** Thermal camera: pale cyan core, cyan, blue, violet, red, green glow. */
  thermal: ['#C9FFF6', '#4BE0F2', '#4C74FF', '#9B5CFF', '#FF3F5E', '#23C45B'],
  /** Rainbow orbit: white-blue core, blue, cyan, green, orange, red rim. */
  aurora: ['#EEF6FF', '#5B8CFF', '#3FDCE6', '#4ED17A', '#FF9A3C', '#E3324C'],
  /** Warm: cream core, amber, orange, red, wine. */
  ember: ['#FFF1CC', '#FFC15A', '#FF7D33', '#F0364A', '#A3134F', '#4E0A33'],
  /** Purples and blues: lavender core, violet, indigo, blue, magenta, deep indigo glow. */
  violet: ['#E9E0FF', '#9D7BFF', '#5B3FF0', '#3F78E6', '#B44FD8', '#2C1FA0'],
  /** Sound-wave rings: pale lime core, lime, green, then blue and violet outer bands. */
  lime: ['#EEF8C4', '#ABD24A', '#62AC3A', '#4A63E6', '#5A3CD8', '#2B2280'],
};

const MAX = 6;
const FALLBACK = FX_PALETTES.thermal;

/** '#rgb' | '#rrggbb' -> [r, g, b] in 0..1 (unparseable -> mid grey). */
export function hexRgb(hex: string): [number, number, number] {
  let h = hex.trim().replace(/^#/, '');
  if (h.length === 3 || h.length === 4) h = h.slice(0, 3).replace(/./g, (c) => c + c);
  const n = Number.parseInt(h.slice(0, 6), 16);
  if (h.length < 6 || Number.isNaN(n)) return [0.5, 0.5, 0.5];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function usable(palette: FxPalette | undefined): FxPalette {
  return palette && palette.length > 0 ? palette.slice(0, MAX) : FALLBACK;
}

/** Shader uniforms for a palette: 6 rgb slots (padded by cycling) + the real count. */
export function paletteUniforms(palette: FxPalette | undefined): { uCol: number[][]; uCount: number } {
  const p = usable(palette);
  const uCol: number[][] = [];
  for (let i = 0; i < MAX; i++) uCol.push(hexRgb(p[i % p.length]));
  return { uCol, uCount: Math.max(2, p.length) };
}

const GROUND: [number, number, number] = [0.055, 0.055, 0.063];

/** The palette color `amount` of the way from the near-black ground, as '#rrggbb'. */
export function tint(color: string, amount: number): string {
  const c = hexRgb(color);
  const out = c.map((v, i) => Math.round((GROUND[i] + (v - GROUND[i]) * amount) * 255));
  return `#${out.map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('')}`;
}

export const GROUND_HEX = '#0e0e10';

/** First (core) and last (outer) colors of a palette, for the non-Skia fallback. */
export function paletteEnds(palette: FxPalette | undefined): { core: string; outer: string; mid: string } {
  const p = usable(palette);
  return { core: p[0], outer: p[p.length - 1], mid: p[Math.floor((p.length - 1) / 2)] };
}
