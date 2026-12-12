import type { TextStyle } from 'react-native';
import type { NavStyle } from '@/core';

import { MINI_PLAYER_HEIGHT, space } from './theme';

// Pure geometry of the phone layout's bottom chrome (see chrome.tsx), kept free of React so it can be tested.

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
  margin: space.lg,
  lift: 6,
  bareInset: space.lg,
};


/** Space between the floating pills. */
export const CHROME_GAP = space.sm;

export function pillGeometryFor(style: NavStyle): PillGeometry {
  return style === 'expressive' ? EXPRESSIVE_PILLS : PILLS;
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
export function chromeInset(style: NavStyle, kind: 'tabs' | 'detail', safeBottom: number, hasTrack: boolean): number {
  if (style === 'classic') return 0;
  const g = pillGeometryFor(style);
  const bottom = dockBottom(g, safeBottom);
  const mini = hasTrack ? MINI_PLAYER_HEIGHT + CHROME_GAP : 0;
  // Detail screens pad the safe area themselves.
  return kind === 'tabs' ? bottom + g.navHeight + CHROME_GAP + mini : mini ? mini + bottom - safeBottom : 0;
}
