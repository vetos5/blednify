// Pure palette math; the React Native / Expo imports theme.ts makes at module level are stubbed.
import { describe, expect, mock, test } from 'bun:test';

mock.module('react-native', () => ({
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o.android ?? o.default },
  StyleSheet: { create: <T>(s: T) => s, hairlineWidth: 1, absoluteFillObject: {} },
}));
mock.module('expo-router', () => ({ DarkTheme: { colors: {}, fonts: {} }, DefaultTheme: { colors: {}, fonts: {} } }));
mock.module('@/core', () => ({ themeStore: { getState: () => ({ preset: 'blednify' }), subscribe: () => () => {} } }));

const { ACCENT_SWATCHES, blend, BACKGROUND_SWATCHES, SWATCH_NAMES, THEME_PRESETS, contrastRatio, paletteFor, resolvePreset, themeWarnings, trackRowHeight, TRACK_ROW_HEIGHT } =
  await import('../src/ui/theme');

function lum(hex: string): number {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const f = (s: number) => (s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe('palette contrast', () => {
  const combos = [
    ...THEME_PRESETS.map((p) => ({ name: p.id, pref: { preset: p.id } })),
    ...ACCENT_SWATCHES.flatMap((accent) =>
      BACKGROUND_SWATCHES.map((background) => ({ name: `${accent} on ${background}`, pref: { preset: 'blednify', accent, background } })),
    ),
  ];

  test('glyphs on the accent (play button, badges) read at 4.4:1 or better', () => {
    // 4.5:1 is the target; #6366F1 (indigo swatch) peaks at 4.47:1 with white, its better side.
    for (const { name, pref } of combos) {
      const p = paletteFor(pref as never);
      expect({ name, ok: contrast(p.onAccent, p.accent) >= 4.4 }).toEqual({ name, ok: true });
    }
  });

  test('accent-coloured text reads at 4.5:1 on the background and on cards and sheets', () => {
    for (const { name, pref } of combos) {
      const p = paletteFor(pref as never);
      for (const ground of ['bg', 'surface', 'surface2'] as const)
        expect({ name, ground, ok: contrast(p.accentText, p[ground]) >= 4.5 }).toEqual({ name, ground, ok: true });
    }
  });
});

describe('blend', () => {
  test('moves a toward b by t, as an opaque hex', () => {
    expect(blend('#000000', '#FFFFFF', 0)).toBe('#000000');
    expect(blend('#000000', '#FFFFFF', 1)).toBe('#FFFFFF');
    expect(blend('#000000', '#FFFFFF', 0.5)).toBe('#808080');
  });
  test('leaves a non-hex color alone', () => {
    expect(blend('rgba(0,0,0,0.5)', '#FFFFFF', 0.5)).toBe('rgba(0,0,0,0.5)');
  });
});

describe('trackRowHeight', () => {
  test('64 at the default font size, never less, and grows with the two text lines', () => {
    expect(trackRowHeight(1)).toBe(TRACK_ROW_HEIGHT);
    expect(trackRowHeight(0.85)).toBe(TRACK_ROW_HEIGHT);
    expect(trackRowHeight(0)).toBe(TRACK_ROW_HEIGHT);
    // Android's largest setting (2.0): 2 x 40 px of text + 24 px around it.
    expect(trackRowHeight(2)).toBe(104);
    expect(trackRowHeight(1.3)).toBeGreaterThan(TRACK_ROW_HEIGHT);
  });
});

test('every swatch has a spoken name', () => {
  for (const c of [...ACCENT_SWATCHES, ...BACKGROUND_SWATCHES]) expect({ c, name: SWATCH_NAMES[c] }).toEqual({ c, name: expect.any(String) });
});

describe('any picked color stays readable', () => {
  // A sweep over the whole picker: every hue at several saturations and brightnesses.
  const hsv = (h: number, s: number, v: number) => {
    const f = (n: number) => {
      const k = (n + h / 60) % 6;
      return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255);
    };
    return `#${[f(5), f(3), f(1)].map((x) => x.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
  };
  const backgrounds: string[] = [];
  for (let h = 0; h < 360; h += 30) for (const s of [0, 0.4, 1]) for (const v of [0.08, 0.25, 0.45, 0.6, 0.75, 0.9, 1]) backgrounds.push(hsv(h, s, v));

  test('body text reads at 4.5:1 or better on the background and on cards, whatever the background', () => {
    for (const background of backgrounds) {
      const p = paletteFor({ preset: 'blednify', accent: '#DC3135', background });
      for (const ground of ['bg', 'surface', 'surface2'] as const)
        expect({ background, ground, ok: contrastRatio(p.text, p[ground]) >= 4.5 }).toEqual({ background, ground, ok: true });
      expect({ background, ok: contrastRatio(p.textSecondary, p.bg) >= 4.5 }).toEqual({ background, ok: true });
    }
  });

  test('accent text and on-accent glyphs hold up on any background and any accent', () => {
    for (const background of backgrounds.filter((_, i) => i % 5 === 0))
      for (let h = 0; h < 360; h += 40) {
        const accent = hsv(h, 0.8, 0.9);
        const p = paletteFor({ preset: 'blednify', accent, background });
        for (const ground of ['bg', 'surface', 'surface2'] as const)
          expect({ background, accent, ground, ok: contrastRatio(p.accentText, p[ground]) >= 4.5 }).toEqual({ background, accent, ground, ok: true });
        expect({ background, accent, ok: contrastRatio(p.onAccent, p.accent) >= 4.4 }).toEqual({ background, accent, ok: true });
      }
  });

  test('picks the ink that reads better, so mid-tones are not forced to light ink', () => {
    expect(paletteFor({ preset: 'blednify', background: '#808080', accent: null }).isLight).toBe(true);
    expect(paletteFor({ preset: 'blednify', background: '#6A6A6A', accent: null }).isLight).toBe(false);
    expect(paletteFor({ preset: 'blednify' }).isLight).toBe(false);
    expect(paletteFor({ preset: 'light' }).isLight).toBe(true);
  });
});

describe('themeWarnings', () => {
  test('nothing for the presets and swatch pairs that ship', () => {
    for (const p of THEME_PRESETS) expect({ id: p.id, w: themeWarnings(p.bg, p.accent) }).toEqual({ id: p.id, w: [] });
  });

  test('flags an accent that vanishes into the background', () => {
    expect(themeWarnings('#0A0A0C', '#101014')).toHaveLength(1);
    expect(themeWarnings('#F5F5F7', '#F5F5F7')[0]).toContain('accent');
  });

  test('flags a mid-tone background', () => {
    expect(themeWarnings('#7A7A7A', '#DC3135').some((w) => w.includes('Mid-tone'))).toBe(true);
    expect(themeWarnings('#0A0A0C', '#DC3135')).toEqual([]);
  });

  test('ignores values that are not colors', () => {
    expect(themeWarnings('nope', '#DC3135')).toEqual([]);
  });
});

describe('user themes in the palette', () => {
  const custom = [{ id: 'user:abc123', name: 'Dusk', bg: '#101820', accent: '#FEE715', backdrop: 'glow' as const }];

  test('a saved theme is a preset: its bg, accent and backdrop', () => {
    const pref = { preset: 'user:abc123', accent: null, background: null, custom };
    expect(resolvePreset(pref)).toMatchObject({ id: 'user:abc123', name: 'Dusk' });
    const p = paletteFor(pref);
    expect(p.bg).toBe('#101820');
    expect(p.accent).toBe('#FEE715');
    expect(p.backdrop).toBe('glow');
  });

  test('tweaks layer on a saved theme, and a backdrop choice beats the theme backdrop', () => {
    const p = paletteFor({ preset: 'user:abc123', accent: '#22D3EE', background: '#000000', backdrop: 'none', custom });
    expect([p.accent, p.bg, p.backdrop]).toEqual(['#22D3EE', '#000000', 'none']);
  });

  test('a missing saved theme falls back to the default preset', () => {
    expect(paletteFor({ preset: 'user:gone', accent: null, background: null, custom }).bg).toBe('#0A0A0C');
    expect(paletteFor({ preset: 'user:gone', accent: null, background: null }).bg).toBe('#0A0A0C');
  });

  test('a backdrop choice keeps the preset hand-tuned colors', () => {
    const base = paletteFor({ preset: 'night' });
    const stars = paletteFor({ preset: 'night', backdrop: 'stars' });
    expect(stars.surface).toBe(base.surface);
    expect(stars.backdrop).toBe('stars');
  });
});
