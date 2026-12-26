// Dock / navigation geometry of the phone layout (ui/chrome-geometry.ts), with and without a gesture bar.
import { describe, expect, mock, test } from 'bun:test';

mock.module('react-native', () => ({
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o.android ?? o.default },
  StyleSheet: { create: <T>(s: T) => s, hairlineWidth: 1, absoluteFillObject: {} },
}));
mock.module('expo-router', () => ({ DarkTheme: { colors: {}, fonts: {} }, DefaultTheme: { colors: {}, fonts: {} } }));
mock.module('@/core', () => ({ themeStore: { getState: () => ({ preset: 'blednify' }), subscribe: () => () => {} } }));

const { CHROME_GAP, LIBRARY_RAIL_HEIGHT, LIBRARY_TRACK_HEIGHT, LIBRARY_TRACK_PAD, WIDE_SELECTION_BAR_HEIGHT, chromeInset, dockBottom, libraryListInset, libraryRailBottom, navStyleShown, pillGeometryFor, selectionBarBox, selectionInset } = await import('../src/ui/chrome-geometry');
const { MINI_PLAYER_HEIGHT, space } = await import('../src/ui/theme');

const GESTURE_BAR = 24;
const MINI = MINI_PLAYER_HEIGHT + CHROME_GAP;

describe('pillGeometryFor', () => {
  test('expressive has its own slimmer pills; every other style shares the standard ones', () => {
    const expressive = pillGeometryFor('expressive');
    expect(expressive.navHeight).toBe(58);
    expect(pillGeometryFor('floating')).toBe(pillGeometryFor('classic'));
    expect(pillGeometryFor('floating').navHeight).toBe(64);
    expect(expressive.navHeight).toBeLessThan(pillGeometryFor('floating').navHeight);
  });
});

describe('dockBottom', () => {
  test('with a gesture bar the lowest pill rests `lift` above it', () => {
    for (const style of ['floating', 'expressive'] as const) {
      const g = pillGeometryFor(style);
      expect(dockBottom(g, GESTURE_BAR)).toBe(GESTURE_BAR + g.lift);
    }
  });
  test('without one: floating sits on the screen edge plus lift, expressive keeps a bare inset', () => {
    expect(dockBottom(pillGeometryFor('floating'), 0)).toBe(8);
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
    for (const style of ['floating', 'expressive'] as const) {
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
    for (const style of ['floating', 'expressive'] as const) {
      expect(chromeInset(style, 'detail', 0, false)).toBe(0);
      expect(chromeInset(style, 'detail', GESTURE_BAR, false)).toBe(0);
    }
  });
  test('detail screens clear only the mini player; the safe area they pad themselves is not counted twice', () => {
    for (const style of ['floating', 'expressive'] as const) {
      const g = pillGeometryFor(style);
      // With a gesture bar: mini + lift (bar inset is already padded by the screen).
      expect(chromeInset(style, 'detail', GESTURE_BAR, true)).toBe(MINI + g.lift);
      // Without one: mini + the whole dock offset.
      expect(chromeInset(style, 'detail', 0, true)).toBe(MINI + dockBottom(g, 0));
    }
  });
});

describe('library section rail', () => {
  test('it is a 34 px chip with 8 px above and below', () => {
    expect(LIBRARY_RAIL_HEIGHT).toBe(34 + 16);
  });
  test('Glass and Expressive hold the chips in a pill track at the rail bottom, so it clears the pill below by a CHROME_GAP', () => {
    expect(LIBRARY_TRACK_HEIGHT).toBe(34 + LIBRARY_TRACK_PAD * 2);
    expect(LIBRARY_TRACK_HEIGHT).toBeLessThanOrEqual(LIBRARY_RAIL_HEIGHT - 8);
    // The rail's bottom edge is a CHROME_GAP above the topmost pill, which is the gap between pills.
    expect(libraryRailBottom('floating', 0, true)).toBe(chromeInset('floating', 'tabs', 0, true));
  });
  test('classic has it in flow, at the page bottom', () => {
    for (const inset of [0, GESTURE_BAR]) {
      for (const track of [false, true]) expect(libraryRailBottom('classic', inset, track)).toBe(0);
    }
  });
  test('the floating styles rest it right above the nav pill, and above the mini player when a track is loaded', () => {
    for (const style of ['floating', 'expressive'] as const) {
      const g = pillGeometryFor(style);
      for (const inset of [0, GESTURE_BAR]) {
        const nav = dockBottom(g, inset) + g.navHeight + CHROME_GAP;
        expect(libraryRailBottom(style, inset, false)).toBe(nav);
        expect(libraryRailBottom(style, inset, true)).toBe(nav + MINI);
      }
    }
  });
  test('it never overlaps the pills: its bottom edge is at least the chrome gap above the top pill', () => {
    for (const style of ['floating', 'expressive'] as const) {
      const g = pillGeometryFor(style);
      for (const track of [false, true]) {
        const pillsTop = dockBottom(g, GESTURE_BAR) + g.navHeight + (track ? CHROME_GAP + MINI_PLAYER_HEIGHT : 0);
        expect(libraryRailBottom(style, GESTURE_BAR, track) - pillsTop).toBe(CHROME_GAP);
      }
    }
  });
  test('list padding adds the rail where it floats, so the last rows clear it', () => {
    for (const style of ['floating', 'expressive'] as const) {
      for (const track of [false, true]) {
        expect(libraryListInset(style, GESTURE_BAR, track, true)).toBe(libraryRailBottom(style, GESTURE_BAR, track) + LIBRARY_RAIL_HEIGHT);
        expect(libraryListInset(style, GESTURE_BAR, track, false)).toBe(chromeInset(style, 'tabs', GESTURE_BAR, track));
      }
    }
  });
  test('classic needs no extra padding: the in-flow rail already ends the page', () => {
    for (const track of [false, true]) {
      expect(libraryListInset('classic', GESTURE_BAR, track, true)).toBe(0);
      expect(libraryListInset('classic', 0, track, false)).toBe(0);
    }
  });
  test('concrete numbers: floating, gesture bar, no track', () => {
    expect(libraryRailBottom('floating', GESTURE_BAR, false)).toBe(GESTURE_BAR + 8 + 64 + 8);
    expect(libraryListInset('floating', GESTURE_BAR, false, true)).toBe(GESTURE_BAR + 8 + 64 + 8 + 50);
  });
});

describe('the selection bar', () => {
  const { TAB_BAR_HEIGHT } = require('../src/ui/theme') as { TAB_BAR_HEIGHT: number };

  test('it takes the navigation’s place: the classic tab strip, or the floating pill’s spot and size', () => {
    expect(selectionBarBox('classic', GESTURE_BAR)).toEqual({ bottom: 0, height: TAB_BAR_HEIGHT + space.xs });
    for (const style of ['floating', 'expressive'] as const) {
      const g = pillGeometryFor(style);
      expect(selectionBarBox(style, GESTURE_BAR)).toEqual({ bottom: dockBottom(g, GESTURE_BAR), height: g.navHeight });
    }
  });

  test('tabs screens need nothing extra: the bar sits where the navigation was (the mini player is hidden meanwhile)', () => {
    for (const style of ['classic', 'floating', 'expressive'] as const) expect(selectionInset(style, 'tabs', GESTURE_BAR, false)).toBe(0);
  });

  test('detail screens clear the bar: they already pad the gesture bar, so only what is above it counts', () => {
    expect(selectionInset('classic', 'detail', GESTURE_BAR, false)).toBe(TAB_BAR_HEIGHT + space.xs);
    for (const style of ['floating', 'expressive'] as const) {
      const g = pillGeometryFor(style);
      for (const inset of [0, GESTURE_BAR]) {
        // The padding is `inset` + this, and the bar's top edge is dockBottom + navHeight from the screen's bottom.
        expect(inset + selectionInset(style, 'detail', inset, false)).toBe(dockBottom(g, inset) + g.navHeight + CHROME_GAP);
      }
    }
  });

  test('the wide layout’s bar floats above the player bar, and pages clear it', () => {
    expect(selectionInset('classic', 'tabs', 0, true)).toBeGreaterThan(WIDE_SELECTION_BAR_HEIGHT);
    expect(selectionInset('classic', 'detail', 0, true)).toBe(selectionInset('classic', 'tabs', 0, true));
  });
});

describe('liquid (Glass on iPhone/iPad web)', () => {
  test('has Apple Music proportions; the other styles keep the standard mini player and no round Search button', () => {
    const liquid = pillGeometryFor('liquid');
    expect(liquid.navHeight).toBe(64);
    expect(liquid.miniHeight).toBe(54);
    expect(liquid.miniRadius).toBe(27);
    expect(liquid.searchSize).toBe(64);
    for (const style of ['classic', 'floating', 'expressive'] as const) {
      expect(pillGeometryFor(style).miniHeight).toBe(MINI_PLAYER_HEIGHT);
      expect(pillGeometryFor(style).searchSize).toBeNull();
    }
  });
  test('the capsule floats 22 px above the screen with a home indicator, 8 px without one', () => {
    const g = pillGeometryFor('liquid');
    expect(dockBottom(g, 34)).toBe(22);
    expect(dockBottom(g, 0)).toBe(8);
  });
  test('tabs clear the capsule and the 54 px mini player; detail screens only the mini player', () => {
    expect(chromeInset('liquid', 'tabs', 34, false)).toBe(22 + 64 + CHROME_GAP);
    expect(chromeInset('liquid', 'tabs', 34, true)).toBe(22 + 64 + CHROME_GAP + 54 + CHROME_GAP);
    expect(chromeInset('liquid', 'detail', 34, false)).toBe(0);
    // The screen pads the 34 px itself: mini + the (negative) lift.
    expect(chromeInset('liquid', 'detail', 34, true)).toBe(54 + CHROME_GAP - 12);
  });
  test('the selection bar takes the capsule\'s place and size', () => {
    expect(selectionBarBox('liquid', 34)).toEqual({ bottom: 22, height: 64 });
    expect(selectionInset('liquid', 'tabs', 34, false)).toBe(0);
    expect(selectionInset('liquid', 'detail', 34, false)).toBe(22 + 64 + CHROME_GAP - 34);
  });
  test('folded, the rail drops to just above the single row of the active tab and the mini player', () => {
    expect(libraryRailBottom('liquid', 34, true, true)).toBe(22 + 54 + CHROME_GAP);
    expect(libraryRailBottom('liquid', 34, true, true)).toBeLessThan(libraryRailBottom('liquid', 34, true));
    // only Liquid Glass folds
    expect(libraryRailBottom('floating', 34, true, true)).toBe(libraryRailBottom('floating', 34, true));
    expect(libraryRailBottom('expressive', 0, false, true)).toBe(libraryRailBottom('expressive', 0, false));
  });
  test('the Library rail sits just above the capsule and the mini player', () => {
    expect(libraryRailBottom('liquid', 34, true)).toBe(chromeInset('liquid', 'tabs', 34, true));
    expect(libraryListInset('liquid', 34, true, true)).toBe(chromeInset('liquid', 'tabs', 34, true) + LIBRARY_RAIL_HEIGHT);
  });
});

describe('the Deck', () => {
  test('is docked like Classic: lists, the rail and detail pages need no inset', () => {
    for (const inset of [0, 24, 48])
      for (const track of [false, true]) {
        for (const kind of ['tabs', 'detail'] as const) expect(chromeInset('deck', kind, inset, track)).toBe(0);
        expect(libraryRailBottom('deck', inset, track)).toBe(0);
        expect(libraryListInset('deck', inset, track, true)).toBe(0);
      }
  });

  test('the selection bar covers its title bar and tabs, and detail pages pad for exactly that', () => {
    expect(selectionBarBox('deck', 24)).toEqual({ bottom: 0, height: 62 });
    expect(selectionInset('deck', 'detail', 24, false)).toBe(62);
    expect(selectionInset('deck', 'tabs', 24, false)).toBe(0);
  });
});

test('fewer effects shows Expressive as Floating and leaves the other styles alone', () => {
  expect(navStyleShown('expressive', true)).toBe('floating');
  expect(navStyleShown('expressive', false)).toBe('expressive');
  for (const s of ['classic', 'floating', 'deck'] as const) expect(navStyleShown(s, true)).toBe(s);
});

describe('one row (turned phones and tablets)', () => {
  test('portrait sizes are untouched', () => {
    for (const style of ['classic', 'floating', 'expressive', 'liquid', 'deck'] as const) expect(pillGeometryFor(style, false)).toBe(pillGeometryFor(style));
  });

  test('the row pills are one 56 dp height and the same object every time', () => {
    for (const style of ['floating', 'expressive', 'liquid'] as const) {
      const g = pillGeometryFor(style, true);
      expect(g).toBe(pillGeometryFor(style, true));
      expect(g.navHeight).toBe(56);
      expect(g.miniHeight).toBe(56);
      expect(g.navHeight - g.navPad * 2).toBeGreaterThanOrEqual(44);
    }
  });

  test('the mini player adds no height under tabs, and detail pages still clear it', () => {
    for (const style of ['floating', 'expressive', 'liquid'] as const) {
      const g = pillGeometryFor(style, true);
      for (const inset of [0, 24]) {
        const bare = chromeInset(style, 'tabs', inset, false, true);
        expect(bare).toBe(dockBottom(g, inset) + g.navHeight + CHROME_GAP);
        expect(chromeInset(style, 'tabs', inset, true, true)).toBe(bare);
        expect(chromeInset(style, 'detail', inset, true, true)).toBe(g.miniHeight + CHROME_GAP + dockBottom(g, inset) - inset);
        expect(libraryRailBottom(style, inset, true, false, true)).toBe(bare);
        expect(libraryListInset(style, inset, true, false, true)).toBe(bare);
      }
    }
  });

  test('the whole bottom chrome leaves most of a 360 dp screen to the page', () => {
    for (const style of ['floating', 'expressive', 'liquid'] as const) expect(chromeInset(style, 'tabs', 24, true, true)).toBeLessThanOrEqual(96);
    expect(selectionBarBox('deck', 0, true)).toEqual({ bottom: 0, height: 56 });
    expect(selectionInset('deck', 'detail', 0, false, true)).toBe(56);
  });
});
