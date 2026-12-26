import type { TextStyle } from 'react-native';
import type { NavStyle } from '@/core';

import { MINI_PLAYER_HEIGHT, space, TAB_BAR_HEIGHT } from './theme';

// Pure geometry of the phone layout's bottom chrome (see chrome.tsx), kept free of React so it can be tested.

/**
 * What the bottom chrome looks like: the navigation style, or `liquid`: Expressive on iPhone/iPad web, which takes Apple's
 * Liquid Glass proportions (a taller capsule with icon-over-label tabs, a round Search button, a slimmer mini player).
 */
export type ChromeLook = NavStyle | 'liquid';

/** Sizes of the floating pills, which depend on the style. */
export type PillGeometry = {
  /** Navigation pill height, and its inner inset around the active indicator. */
  navHeight: number;
  navPad: number;
  /** Space between tab slots, and the tab icon size. */
  tabGap: number;
  tabIcon: number;
  /** Active tab label: Expressive sets its own size, the others use the text variant's. */
  label: TextStyle | null;
  miniRadius: number;
  /** Mini player pill height. */
  miniHeight: number;
  /** Diameter of the round Search button beside the navigation capsule, when Search is pulled out of it (liquid). */
  searchSize: number | null;
  /** Distance from the screen sides. */
  margin: number;
  /** The lowest pill rests `lift` above the gesture bar, or above `bareInset` on a screen without one. */
  lift: number;
  bareInset: number;
};

const PILLS: PillGeometry = {
  navHeight: 64,
  navPad: 6,
  tabGap: 0,
  tabIcon: 24,
  label: null,
  miniRadius: MINI_PLAYER_HEIGHT / 2,
  miniHeight: MINI_PLAYER_HEIGHT,
  searchSize: null,
  margin: space.md,
  lift: space.sm,
  bareInset: 0,
};

/** A 58 px stadium with a 5 px inset, so the 48 px indicator sits tight inside it; 16 px from the sides. */
const EXPRESSIVE_PILLS: PillGeometry = {
  navHeight: 58,
  navPad: 5,
  tabGap: space.sm,
  tabIcon: 22,
  label: { fontSize: 13, lineHeight: 18, fontWeight: '600', letterSpacing: 0 },
  miniRadius: 28,
  miniHeight: MINI_PLAYER_HEIGHT,
  searchSize: null,
  margin: space.lg,
  lift: 6,
  bareInset: space.lg,
};

/**
 * Apple Music's iOS 26 tab bar: a 64 px capsule inset 4 px around its droplet indicator, tabs with the icon above a
 * short label, Search as its own 64 px round button, and a 54 px mini player capsule above. The capsule floats a little
 * lower than the other styles (it overlaps the home indicator's strip like Apple's), so `lift` is negative: with a
 * 34 px home indicator the lowest pill rests 22 px above the screen's bottom edge, without one 8 px.
 */
const LIQUID_PILLS: PillGeometry = {
  navHeight: 64,
  navPad: 4,
  tabGap: 0,
  tabIcon: 24,
  label: null,
  miniRadius: 27,
  miniHeight: 54,
  searchSize: 64,
  margin: space.lg,
  lift: -12,
  bareInset: 20,
};

/** Styles that sit in the layout flow, so content ends above them instead of scrolling underneath. */
export function isDocked(style: ChromeLook): boolean {
  return style === 'classic' || style === 'deck';
}

/** Parts of the Deck (components/Deck.tsx): its title bar, and the row of tab buttons with the space around it. */
export const DECK_TITLE_HEIGHT = 15;
export const DECK_TABS_HEIGHT = 47;

/** Space between the floating pills. */
export const CHROME_GAP = space.sm;

/*
 * `row`: turned phones and tablets (see layout-pure `ScreenShape`). Two stacked bars would take half a 360 dp screen,
 * so the navigation and the mini player share one slim row.
 */

/** The floating navigation pill's width beside the mini player: three tabs with room for the active one's label. */
export const ROW_NAV_WIDTH = 288;
/** The classic tab bar's three tabs beside the mini player. */
export const ROW_TABS_WIDTH = 216;
/** Height of the Deck's single row, without the safe-area inset. */
export const DECK_ROW_HEIGHT = 56;
export const ROW_PILL_HEIGHT = 56;

function rowPills(g: PillGeometry): PillGeometry {
  return {
    ...g,
    navHeight: ROW_PILL_HEIGHT,
    miniHeight: ROW_PILL_HEIGHT,
    miniRadius: ROW_PILL_HEIGHT / 2,
    searchSize: g.searchSize === null ? null : ROW_PILL_HEIGHT,
  };
}
const ROW_PILLS = rowPills(PILLS);
const ROW_EXPRESSIVE_PILLS = rowPills(EXPRESSIVE_PILLS);
const ROW_LIQUID_PILLS = rowPills(LIQUID_PILLS);

export function pillGeometryFor(style: ChromeLook, row = false): PillGeometry {
  if (style === 'liquid') return row ? ROW_LIQUID_PILLS : LIQUID_PILLS;
  if (style === 'expressive') return row ? ROW_EXPRESSIVE_PILLS : EXPRESSIVE_PILLS;
  return row ? ROW_PILLS : PILLS;
}

/** Distance from the screen bottom to the lowest floating pill. `safeBottom` is the gesture-bar / nav-bar inset. */
export function dockBottom(g: PillGeometry, safeBottom: number): number {
  return (safeBottom > 0 ? safeBottom : g.bareInset) + g.lift;
}

/**
 * Extra bottom padding a scrolling screen needs so its last rows clear the floating chrome; 0 with the
 * classic bar. `tabs` screens sit under the navigation pill and the mini player, `detail` screens (which
 * already pad the safe area) only under the mini player.
 */
export function chromeInset(style: ChromeLook, kind: 'tabs' | 'detail', safeBottom: number, hasTrack: boolean, row = false): number {
  if (isDocked(style)) return 0;
  const g = pillGeometryFor(style, row);
  const bottom = dockBottom(g, safeBottom);
  const mini = hasTrack ? g.miniHeight + CHROME_GAP : 0;
  // In one row the mini player sits beside the navigation and adds no height to it.
  if (kind === 'tabs') return bottom + g.navHeight + CHROME_GAP + (row ? 0 : mini);
  // Detail screens pad the safe area themselves.
  return mini ? mini + bottom - safeBottom : 0;
}

/** Height of a Library section chip (ui/components/Chip.tsx). */
const CHIP_HEIGHT = 34;
/** The Library's section rail: a row of chips with `space.sm` above and below. */
export const LIBRARY_RAIL_HEIGHT = CHIP_HEIGHT + space.sm * 2;
/** Inset of the chips inside Expressive's pill track, like the navigation pill's inset around its indicator. */
export const LIBRARY_TRACK_PAD = space.xs;
/** Expressive (and Liquid Glass) holds the chips in one pill track; it sits at the bottom of the rail, a `CHROME_GAP` above the pill below. */
export const LIBRARY_TRACK_HEIGHT = CHIP_HEIGHT + LIBRARY_TRACK_PAD * 2;

/**
 * Distance from the screen bottom to the Library's section rail. The floating styles lay it over the page
 * just above the pills (and the mini player, when a track is loaded); the classic bar has it in the page's
 * flow, so it needs no offset.
 */
export function libraryRailBottom(style: ChromeLook, safeBottom: number, hasTrack: boolean, minimized = false, row = false): number {
  // Liquid's folded tab bar is one row (the active tab's button beside the mini player), so the rail drops to just above it.
  if (minimized && style === 'liquid') return dockBottom(pillGeometryFor(style), safeBottom) + pillGeometryFor(style).miniHeight + CHROME_GAP;
  return chromeInset(style, 'tabs', safeBottom, hasTrack, row);
}

/**
 * Bottom padding for a Library list: the chrome, plus the rail when it floats over the page. With the
 * classic bar the rail is in flow under the list, and without a rail (the wide layout) there is nothing to add.
 */
export function libraryListInset(style: ChromeLook, safeBottom: number, hasTrack: boolean, rail: boolean, row = false): number {
  const floatingRail = rail && !isDocked(style) ? LIBRARY_RAIL_HEIGHT : 0;
  return chromeInset(style, 'tabs', safeBottom, hasTrack, row) + floatingRail;
}

/** Height of the selection action bar in the wide layout (a card floating above the player bar). */
export const WIDE_SELECTION_BAR_HEIGHT = 64;

/** The classic tab bar's own height: its row plus the space above it (components/TabBar.tsx), without the safe-area inset. */
export const CLASSIC_BAR_HEIGHT = TAB_BAR_HEIGHT + space.xs;

/**
 * Where the selection action bar (components/SelectionBars.tsx) sits, and how tall it is. It takes the place of the
 * navigation: the classic tab bar's strip, or the floating navigation pill's spot. `bottom` is its distance from the
 * screen's bottom, `height` excludes the gesture-bar inset the classic strip adds.
 */
export function selectionBarBox(style: ChromeLook, safeBottom: number, row = false): { bottom: number; height: number } {
  if (style === 'classic') return { bottom: 0, height: CLASSIC_BAR_HEIGHT };
  if (style === 'deck') return { bottom: 0, height: row ? DECK_ROW_HEIGHT : DECK_TITLE_HEIGHT + DECK_TABS_HEIGHT };
  const g = pillGeometryFor(style, row);
  return { bottom: dockBottom(g, safeBottom), height: g.navHeight };
}

/**
 * Extra bottom padding a list needs while the selection bar is up, on top of `chromeInset` (which already assumes no mini
 * player then). `tabs` screens give way to the bar where the navigation was, so they need nothing; `detail` screens
 * (which pad the safe area themselves) clear the bar. The wide layout's bar floats above the player bar.
 */
export function selectionInset(style: ChromeLook, kind: 'tabs' | 'detail', safeBottom: number, wide: boolean, row = false): number {
  if (wide) return WIDE_SELECTION_BAR_HEIGHT + space.lg * 2;
  if (kind === 'tabs') return 0;
  const box = selectionBarBox(style, safeBottom, row);
  // The docked styles' strip also covers the safe area, which the screen already pads.
  return isDocked(style) ? box.height : box.bottom + box.height + CHROME_GAP - safeBottom;
}

/**
 * The navigation style drawn for a saved one. Expressive is its glass: without it ("Fewer effects") it would be a second
 * Floating, so it is Floating, and the settings don't offer it. The saved choice stays for when the effects come back.
 */
export function navStyleShown(style: NavStyle, lite: boolean): NavStyle {
  return lite && style === 'expressive' ? 'floating' : style;
}
