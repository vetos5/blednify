import { useMemo } from 'react';
import { Dimensions, Platform, useWindowDimensions } from 'react-native';

import { desktopLayout, isTouchPhone, PORTRAIT_PHONE, screenShape, WIDE_MIN_WIDTH, type ScreenShape } from './layout-pure';
import { trackRowHeight } from './theme';

export { WIDE_MIN_WIDTH, type ScreenShape };

/*
 * Wide layout: the web app in a desktop browser or on a tablet (from WIDE_MIN_WIDTH). It swaps the phone's bottom
 * tabs and full-screen player for a sidebar, a persistent player bar and a side panel (see `ui/desktop`).
 * Native apps and phones' browsers keep the phone layout at any size; what a turned phone or a tablet changes in
 * it is `ScreenShape`.
 */
/** Below this the sidebar collapses to an icon rail. */
export const SIDEBAR_FULL_MIN_WIDTH = 1100;
/** Below this the queue / lyrics panel overlays the page instead of sitting beside it. */
export const PANEL_INLINE_MIN_WIDTH = 1180;

export const SIDEBAR_WIDTH = 248;
export const SIDEBAR_RAIL_WIDTH = 72;
export const PANEL_WIDTH = 352;
export const PLAYER_BAR_HEIGHT = 84;
/**
 * The phone layout's top row below the status bar: the back / close button (44) and the gap above it (ScreenHeader,
 * FloatingBack, the player's close button). Overlays that drop from the top start below it so they never cover Back.
 */
export const HEADER_ROW_HEIGHT = 48;

const isWeb = Platform.OS === 'web';

/** Fixed for the life of the page: the screen's size and its main pointer, not the window or the keyboard. */
const touchPhone =
  isWeb &&
  typeof window !== 'undefined' &&
  isTouchPhone(window.matchMedia?.('(pointer: coarse)').matches === true, window.screen.width, window.screen.height);

const isWideAt = (width: number) => desktopLayout({ web: isWeb, width, touchPhone });

export function useIsWide(): boolean {
  return isWideAt(useWindowDimensions().width);
}

/** Same as `useIsWide`, for event handlers and other code outside render. */
export function isWideNow(): boolean {
  return isWideAt(Dimensions.get('window').width);
}

const shapeAt = (width: number, height: number) => (isWideAt(width) ? PORTRAIT_PHONE : screenShape(width, height));

/** The phone layout's variant for this window; all false for a portrait phone and for the desktop layout. */
export function useScreenShape(): ScreenShape {
  const { width, height } = useWindowDimensions();
  const { tablet, split, short, row } = shapeAt(width, height);
  return useMemo(() => ({ tablet, split, short, row }), [tablet, split, short, row]);
}

export function screenShapeNow(): ScreenShape {
  const { width, height } = Dimensions.get('window');
  return shapeAt(width, height);
}

/** True while the last pointer the user touched the page with is a mouse or pen (not a finger). */
let finePointer = isWeb && typeof window !== 'undefined' && window.matchMedia?.('(pointer: fine)').matches === true;
if (isWeb && typeof window !== 'undefined') {
  window.addEventListener(
    'pointerdown',
    (e) => {
      finePointer = e.pointerType !== 'touch';
    },
    { capture: true, passive: true },
  );
}
export const usesFinePointer = () => finePointer;

/** Page side padding: roomier in the wide layout. */
export function useGutter(): number {
  return useIsWide() ? 32 : 16;
}

const READABLE = { width: '100%', maxWidth: 760, alignSelf: 'center' } as const;

/** Form-like pages (settings, appearance) keep a readable column on anything wider than a portrait phone. */
export function useReadableColumn() {
  const wide = useIsWide();
  return useScreenShape().row || wide ? READABLE : null;
}

/** `trackRowHeight` for the current system font scale (see theme.ts). */
export function useTrackRowHeight(): number {
  return trackRowHeight(useWindowDimensions().fontScale);
}
