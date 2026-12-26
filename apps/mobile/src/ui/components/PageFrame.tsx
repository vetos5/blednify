import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useScreenShape } from '../layout';
import { readableMargin } from '../layout-pure';

export type SideMargin = { left: number; right: number };

const NONE: SideMargin = { left: 0, right: 0 };
const PageMargin = createContext<SideMargin | null>(null);

/** The space a `PageFrame` leaves at the sides of the page you are in; backgrounds reach across it. */
export function usePageMargin(): SideMargin {
  return useContext(PageMargin) ?? NONE;
}

/** The side insets (cutout, navigation bar) still to be padded here: none inside a `PageFrame`, which already did. */
export function useOwnSideInsets(): SideMargin {
  const framed = useContext(PageMargin) !== null;
  const insets = useSafeAreaInsets();
  return framed ? NONE : { left: insets.left, right: insets.right };
}

/**
 * Keeps a whole page clear of a turned phone's cutout and side navigation bar, and on a tablet no wider than `max`,
 * centred. A portrait phone has neither, so the page fills the screen as it always did. Pages that lay the sides out
 * themselves (the player, lyrics, album and artist pages) don't get one.
 */
export function PageFrame({ max, children }: { max: number; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { tablet } = useScreenShape();
  const centred = tablet ? readableMargin(width - insets.left - insets.right, max) : 0;
  const left = insets.left + centred;
  const right = insets.right + centred;
  const margin = useMemo(() => ({ left, right }), [left, right]);
  return (
    <PageMargin.Provider value={margin}>
      {/* Always the same view, so turning the screen never remounts the page. */}
      <View style={{ flex: 1, paddingLeft: left, paddingRight: right }}>{children}</View>
    </PageMargin.Provider>
  );
}
