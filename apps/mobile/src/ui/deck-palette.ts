import { blend, contrastRatio, shadeTo, type Palette } from './theme';
import { msg } from '@/i18n';

/** Colors of the Deck (components/Deck.tsx) and of the Silver theme's hardware parts. */
export type DeckPalette = {
  /** Metal, from its lit edge to its shade. */
  m1: string;
  m2: string;
  m3: string;
  m4: string;
  /** The ring a button sits in, and the polish (gradient stops) of round caps, pills and the cover's frame. */
  ring: string;
  cap: readonly string[];
  pill: readonly string[];
  frame: readonly string[];
  /** The dark outline around every part. */
  edge: string;
  /** Print on metal, and lit symbols on metal (play, Queue). */
  ink: string;
  glyph: string;
  /** Title bar, top to bottom, and its lettering. */
  t1: string;
  t2: string;
  t3: string;
  title: string;
  /** LCD: its lit top, its face, its dark lower band, and what is written on it. */
  l1: string;
  l2: string;
  l3: string;
  lit: string;
  /** Unlit segments of the clock. */
  ghost: string;
  /** Indicator lamps: green on any metal, as on real players. */
  ledOn: string;
  ledGlow: string;
  ledOff: string;
};

const LED = { ledOn: '#3DF06B', ledGlow: 'rgba(61,240,107,0.38)', ledOff: '#3C5244' };

/** The usual polish of a metal: caps lit at both ends, pills from above, in a ring of its shade. */
const polish = (m: Pick<DeckPalette, 'm1' | 'm2' | 'm3' | 'm4'>) => ({
  ...m,
  ring: m.m4,
  cap: [m.m1, `${m.m2} 55%`, m.m1],
  pill: [m.m1, m.m2],
  frame: [m.m1, `${m.m3} 60%`, m.m2],
});

const SILVER: DeckPalette = {
  ...polish({ m1: '#F4F5F7', m2: '#D3D7DE', m3: '#A4ABB8', m4: '#7D8594' }),
  edge: '#10182C',
  ink: '#141A28',
  glyph: '#2450A6',
  t1: '#5B6F9C',
  t2: '#1C2B52',
  t3: '#2C3F6E',
  title: msg('#C3CDE3'),
  l1: '#3E63AB',
  l2: '#1B3B7A',
  l3: '#08225C',
  lit: '#DBE7FF',
  ghost: 'rgba(255,255,255,0.08)',
  ...LED,
};

/**
 * Silver's dark twin: gunmetal, and the LCD with its backlight turned down. Dark metal only looks like chrome with a hard
 * shine, so its buttons are bright at the rims, in a light ring, and no lighter than `m1` where their symbols are.
 */
const GRAPHITE: DeckPalette = {
  m1: '#4B515D',
  m2: '#393E49',
  m3: '#272B33',
  m4: '#14161B',
  ring: '#7D8594',
  cap: ['#9AA2B1', '#4A505C 30%', '#2C3039 58%', '#6E7685'],
  pill: ['#8A92A1', '#434955 32%', '#2F333C 70%', '#5A616F'],
  frame: ['#8D95A5', '#3A3F4A 60%', '#626A79'],
  edge: '#06080D',
  ink: '#F2F5FB',
  glyph: '#A9CBFF',
  t1: '#3E5286',
  t2: '#111C3A',
  t3: '#1F2D54',
  title: '#B9C5E0',
  l1: '#24458A',
  l2: '#0E2147',
  l3: '#06122E',
  lit: '#CFE0FF',
  ghost: 'rgba(255,255,255,0.07)',
  ...LED,
};

/** `color` moved towards `to` until it reads at `min`:1 on every one of `grounds`. */
function reach(color: string, to: string, grounds: readonly string[], min = 4.5): string {
  let c = color;
  for (let t = 0.1; t <= 1.001 && grounds.some((g) => contrastRatio(c, g) < min); t += 0.1) c = blend(color, to, Math.min(1, t));
  return c;
}

/** A metal set with its LCD, title bars and lit symbols in the picked backlight `color`, each as dark as the blue ones. */
function lit(set: DeckPalette, color: string | null): DeckPalette {
  if (!color) return set;
  const as = (own: string) => shadeTo(color, contrastRatio(own, '#FFFFFF'));
  const [l1, l2, l3] = [as(set.l1), as(set.l2), as(set.l3)];
  // Title bars are greyer than the glass, so they stay part of the metal.
  const [t1, t2, t3] = [set.t1, set.t2, set.t3].map((t) => shadeTo(blend(as(t), '#5A5F6B', 0.3), contrastRatio(t, '#FFFFFF')));
  return {
    ...set,
    l1,
    l2,
    l3,
    lit: reach(blend(color, '#FFFFFF', 0.72), '#FFFFFF', [l1, l2, l3]),
    t1,
    t2,
    t3,
    title: reach(blend(color, '#D5D8E0', 0.75), '#FFFFFF', [t2, t3]),
    glyph: reach(color, contrastRatio(set.m1, '#FFFFFF') > 4.5 ? '#FFFFFF' : '#000000', [set.m1, set.m2]),
  };
}

function derive(p: Palette): DeckPalette {
  if (p.silver) return lit(p.metal === 'graphite' ? GRAPHITE : SILVER, p.backlight);
  // The LCD glows in the theme's accent; dark enough that light lettering always reads on it.
  let l1 = blend(p.accent, '#000000', 0.45);
  while (contrastRatio(l1, '#FFFFFF') < 6) l1 = blend(l1, '#000000', 0.12);
  const l2 = blend(l1, '#000000', 0.38);
  const l3 = blend(l1, '#000000', 0.66);
  const lcd = { l1, l2, l3, lit: reach(blend(p.accent, '#FFFFFF', 0.82), '#FFFFFF', [l1, l2, l3]), ghost: 'rgba(255,255,255,0.08)' };
  if (p.isLight) {
    const m = [SILVER.m1, SILVER.m2, SILVER.m3];
    const t2 = blend(l2, '#1A1A22', 0.45);
    return { ...SILVER, ...lcd, edge: '#17171C', glyph: reach(p.accent, '#000000', m), t1: blend(t2, '#FFFFFF', 0.3), t2, t3: blend(t2, '#FFFFFF', 0.12) };
  }
  // Dark themes: gunmetal with a little of the background's own hue in it.
  const metal = (hex: string) => blend(hex, p.bg, 0.25);
  const m1 = metal('#64656F');
  return {
    ...polish({ m1, m2: metal('#43444D'), m3: metal('#2C2D34'), m4: metal('#17181C') }),
    edge: '#000000',
    ink: '#FFFFFF',
    glyph: reach(p.accent, '#FFFFFF', [m1]),
    t1: metal('#44454E'),
    t2: metal('#15151A'),
    t3: metal('#292A31'),
    title: '#B4B5C0',
    ...lcd,
    ...LED,
  };
}

const cache = new WeakMap<Palette, DeckPalette>();

/** The Deck's metal and LCD in the active theme: silver or gunmetal with a blue LCD in the metal themes, else the theme's own colors. */
export function deckPalette(p: Palette): DeckPalette {
  let d = cache.get(p);
  if (!d) {
    d = derive(p);
    cache.set(p, d);
  }
  return d;
}
