import { describe, expect, mock, test } from 'bun:test';

mock.module('react-native', () => ({
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o.android ?? o.default },
  StyleSheet: { create: <T>(s: T) => s, hairlineWidth: 1, absoluteFillObject: {} },
}));
mock.module('expo-router', () => ({ DarkTheme: { colors: {}, fonts: {} }, DefaultTheme: { colors: {}, fonts: {} } }));
mock.module('@/core', () => ({ themeStore: { getState: () => ({ preset: 'blednify' }), subscribe: () => () => {} } }));

const { ACCENT_SWATCHES, BACKGROUND_SWATCHES, contrastRatio, darkVariantOf, isLcd, LCD_PALETTE, metalOf, NIGHT_LCD_PALETTE, paletteFor, THEME_PRESETS } = await import('../src/ui/theme');
const { deckPalette } = await import('../src/ui/deck-palette');
const { nextFrame, segmentsOf, SPECTRUM_FRAMES, spectrumStrip, spectrumWidth } = await import('../src/ui/lcd-pure');

const reads = (fg: string, bg: string, min = 4.5) => contrastRatio(fg, bg) >= min;

describe('Silver 2000s and Graphite 2000s', () => {
  const twins = [
    // `grounds`: the end of the metal backdrop nearest to the ink (Silver's shaded bottom, Graphite's lit top).
    { id: 'silver', isLight: true, lcd: LCD_PALETTE, grounds: ['#C7CAD0'] },
    { id: 'graphite', isLight: false, lcd: NIGHT_LCD_PALETTE, grounds: ['#3B3D43'] },
  ].map((t) => ({ ...t, p: paletteFor({ preset: t.id, accent: null, background: null }) }));

  test('are the only metal looks, and custom colors on top of them go back to a plain theme', () => {
    for (const { id, isLight, p } of twins) {
      expect({ id, silver: p.silver, isLight: p.isLight }).toEqual({ id, silver: true, isLight });
      expect(paletteFor({ preset: id, accent: '#DC3135', background: null }).silver).toBe(false);
      expect(paletteFor({ preset: id, accent: null, background: '#101010' }).silver).toBe(false);
    }
    const ids = twins.map((t) => t.id);
    for (const p of THEME_PRESETS.filter((x) => !ids.includes(x.id))) expect(paletteFor({ preset: p.id, accent: null, background: null }).silver).toBe(false);
  });

  test('text reads on every metal surface, plate and end of the backdrop', () => {
    for (const { id, p, grounds } of twins) {
      for (const ground of [p.bg, p.surface, p.surface2, p.surface3, ...metalOf(p).plate, ...grounds])
        for (const ink of ['text', 'textSecondary', 'textTertiary', 'danger'] as const) expect({ id, ground, ink, ok: reads(p[ink], ground) }).toEqual({ id, ground, ink, ok: true });
      for (const fill of [p.accent, p.accentDeep]) expect({ id, fill, ok: reads(p.onAccent, fill) }).toEqual({ id, fill, ok: true });
    }
  });

  test('their dark palette is the LCD, and text reads on it', () => {
    for (const { id, p, lcd } of twins) {
      expect(darkVariantOf(p)).toBe(lcd);
      expect(isLcd(lcd)).toBe(true);
      expect(metalOf(lcd)).toBe(metalOf(p));
      for (const ground of ['bg', 'surface', 'surface2'] as const)
        for (const ink of ['text', 'textSecondary', 'textTertiary', 'accentText', 'danger'] as const)
          expect({ id, ground, ink, ok: reads(lcd[ink], lcd[ground]) }).toEqual({ id, ground, ink, ok: true });
    }
  });
});

describe('deckPalette', () => {
  const prefs = [
    ...THEME_PRESETS.map((p) => ({ preset: p.id, accent: null, background: null })),
    ...ACCENT_SWATCHES.flatMap((accent) => BACKGROUND_SWATCHES.map((background) => ({ preset: 'blednify', accent, background }))),
  ];

  test('lettering reads on the metal and on the LCD in every theme', () => {
    for (const pref of prefs) {
      const d = deckPalette(paletteFor(pref));
      const bad = [
        ...[d.m1, d.m2].filter((m) => !reads(d.ink, m)).map((m) => `ink on ${m}`),
        ...[d.m1, d.m2].filter((m) => !reads(d.glyph, m)).map((m) => `glyph ${d.glyph} on ${m}`),
        ...[d.l1, d.l2, d.l3].filter((l) => !reads(d.lit, l)).map((l) => `lit ${d.lit} on ${l}`),
        ...(reads(d.title, d.t2) ? [] : ['title']),
      ];
      expect({ pref, bad }).toEqual({ pref, bad: [] });
    }
  });

  test('lamps are green everywhere, and one palette is built per theme', () => {
    for (const pref of prefs.slice(0, THEME_PRESETS.length)) expect(deckPalette(paletteFor(pref)).ledOn).toBe('#3DF06B');
    const p = paletteFor({ preset: 'ocean', accent: null, background: null });
    expect(deckPalette(p)).toBe(deckPalette(p));
  });
});

describe('LCD', () => {
  test('a digit lights its segments and leaves the rest as ghosts', () => {
    expect(segmentsOf('8').ghost).toBe('');
    expect(segmentsOf('1').lit.match(/M/g)).toHaveLength(2);
    for (const c of '0123456789') expect((segmentsOf(c).lit + segmentsOf(c).ghost).match(/M/g)).toHaveLength(7);
  });

  test('the analyser strip holds every frame, inside its height, and is the same each time', () => {
    const d = spectrumStrip(18, 19);
    expect(d.match(/M/g)).toHaveLength(18 * SPECTRUM_FRAMES);
    expect(spectrumStrip(18, 19)).toBe(d);
    for (const [, x, y] of d.matchAll(/M([\d.]+) ([\d.]+)h/g)) {
      expect(Number(x)).toBeLessThan(spectrumWidth(18) * SPECTRUM_FRAMES);
      expect(Number(y)).toBeGreaterThanOrEqual(0);
    }
  });

  test('each step shows another playing frame, never the resting one', () => {
    for (let cur = 0; cur < SPECTRUM_FRAMES; cur++)
      for (const r of [0, 0.2, 0.5, 0.93, 0.999]) {
        const f = nextFrame(cur, () => r);
        expect(f).not.toBe(cur);
        expect(f).toBeGreaterThan(0);
        expect(f).toBeLessThan(SPECTRUM_FRAMES);
      }
  });
});
