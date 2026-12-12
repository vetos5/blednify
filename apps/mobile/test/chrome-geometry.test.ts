// Dock / navigation geometry of the phone layout (ui/chrome-geometry.ts), with and without a gesture bar.
import { describe, expect, mock, test } from 'bun:test';

mock.module('react-native', () => ({
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o.android ?? o.default },
  StyleSheet: { create: <T>(s: T) => s, hairlineWidth: 1, absoluteFillObject: {} },
}));
mock.module('expo-router', () => ({ DarkTheme: { colors: {}, fonts: {} }, DefaultTheme: { colors: {}, fonts: {} } }));
mock.module('@/core', () => ({ themeStore: { getState: () => ({ preset: 'blednify' }), subscribe: () => () => {} } }));

const { CHROME_GAP, chromeInset, dockBottom, pillGeometryFor } = await import('../src/ui/chrome-geometry');
const { MINI_PLAYER_HEIGHT } = await import('../src/ui/theme');

const GESTURE_BAR = 24;
const MINI = MINI_PLAYER_HEIGHT + CHROME_GAP;

describe('pillGeometryFor', () => {
  test('expressive has its own slimmer pills; every other style shares the standard ones', () => {
    const expressive = pillGeometryFor('expressive');
    expect(expressive.navHeight).toBe(58);
    expect(pillGeometryFor('floating')).toBe(pillGeometryFor('glass'));
    expect(pillGeometryFor('floating')).toBe(pillGeometryFor('classic'));
    expect(pillGeometryFor('floating').navHeight).toBe(64);
    expect(expressive.navHeight).toBeLessThan(pillGeometryFor('glass').navHeight);
  });
});

describe('dockBottom', () => {
  test('with a gesture bar the lowest pill rests `lift` above it', () => {
    for (const style of ['floating', 'glass', 'expressive'] as const) {
      const g = pillGeometryFor(style);
      expect(dockBottom(g, GESTURE_BAR)).toBe(GESTURE_BAR + g.lift);
    }
  });
  test('without one: floating and glass sit on the screen edge plus lift, expressive keeps a bare inset', () => {
    expect(dockBottom(pillGeometryFor('floating'), 0)).toBe(8);
    expect(dockBottom(pillGeometryFor('glass'), 0)).toBe(8);
    expect(dockBottom(pillGeometryFor('expressive'), 0)).toBe(16 + 6);
  });
  test('a larger inset only ever raises the dock', () => {
    const g = pillGeometryFor('expressive');
    expect(dockBottom(g, 48)).toBeGreaterThan(dockBottom(g, 24));
    expect(dockBottom(g, 24)).toBeGreaterThan(dockBottom(g, 0));
  });
});

describe('chromeInset', () => {
  test('classic never needs extra padding', () => {
    for (const kind of ['tabs', 'detail'] as const) {
      for (const inset of [0, GESTURE_BAR]) {
        for (const track of [false, true]) expect(chromeInset('classic', kind, inset, track)).toBe(0);
      }
    }
  });
  test('tabs clear the nav pill, plus the mini player when something is loaded', () => {
    for (const style of ['floating', 'glass', 'expressive'] as const) {
      const g = pillGeometryFor(style);
      for (const inset of [0, GESTURE_BAR]) {
        const base = dockBottom(g, inset) + g.navHeight + CHROME_GAP;
        expect(chromeInset(style, 'tabs', inset, false)).toBe(base);
        expect(chromeInset(style, 'tabs', inset, true)).toBe(base + MINI);
      }
    }
  });
  test('tabs, concrete numbers: floating on a gesture-bar phone, expressive on a 3-button-nav phone', () => {
    expect(chromeInset('floating', 'tabs', GESTURE_BAR, false)).toBe(GESTURE_BAR + 8 + 64 + 8);
    expect(chromeInset('expressive', 'tabs', 0, true)).toBe(16 + 6 + 58 + 8 + MINI);
  });
  test('detail screens need nothing without a track', () => {
    for (const style of ['floating', 'glass', 'expressive'] as const) {
      expect(chromeInset(style, 'detail', 0, false)).toBe(0);
      expect(chromeInset(style, 'detail', GESTURE_BAR, false)).toBe(0);
    }
  });
  test('detail screens clear only the mini player; the safe area they pad themselves is not counted twice', () => {
    for (const style of ['floating', 'glass', 'expressive'] as const) {
      const g = pillGeometryFor(style);
      // With a gesture bar: mini + lift (bar inset is already padded by the screen).
      expect(chromeInset(style, 'detail', GESTURE_BAR, true)).toBe(MINI + g.lift);
      // Without one: mini + the whole dock offset.
      expect(chromeInset(style, 'detail', 0, true)).toBe(MINI + dockBottom(g, 0));
    }
  });
});
