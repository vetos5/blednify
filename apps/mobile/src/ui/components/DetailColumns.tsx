/**
 * A turned phone's (or landscape tablet's) album, artist and playlist pages: the header in a column of its own, the
 * songs beside it at the screen's full height. Upright, the header scrolls at the top of the list as always.
 */
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useChromeInset, useShowsMini } from '../chrome';
import { useIsWide, useScreenShape } from '../layout';
import { detailPaneWidth } from '../layout-pure';
import { space } from '../theme';
import { isTv } from '../tv/tv';
import { TV_RAIL_WIDTH } from '../tv/tv-pure';
import { useOwnSideInsets } from './PageFrame';

export type DetailPane = {
  /** The column's width, the left side inset included. */
  width: number;
  /** The height the header can be seen in: the screen's, less the bottom inset and the mini player. */
  height: number;
  left: number;
  right: number;
};

/** The header's own column, or null while the header belongs to the list. */
export function useDetailPane(): DetailPane | null {
  const { split } = useScreenShape();
  const wide = useIsWide();
  const window = useWindowDimensions();
  // The TV's navigation rail stands beside every page that has columns.
  const width = window.width - (isTv ? TV_RAIL_WIDTH : 0);
  const height = window.height;
  const { left, right } = useOwnSideInsets();
  const { bottom } = useSafeAreaInsets();
  const mini = useShowsMini() ? MINI_SPACE : 0;
  if (!split || wide) return null;
  return { width: detailPaneWidth(width - left - right) + left, height: height - bottom - mini, left, right };
}

/** What the mini player takes off the bottom, near enough for sizing the header's art. */
const MINI_SPACE = 68;

export function DetailColumns({
  pane,
  header,
  backdrop,
  bleed = false,
  children,
}: {
  pane: DetailPane | null;
  header: ReactNode;
  /** What tints the top of the page behind both columns. */
  backdrop?: ReactNode;
  /** The header's art runs to the screen's edge, under the cutout. */
  bleed?: boolean;
  /** The list, which leaves its header out while `pane` is set. */
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const chromeInset = useChromeInset('detail');
  return (
    // The list stays in the same place in the tree, so turning the screen keeps its scroll.
    <View style={styles.row}>
      {pane ? <View style={styles.backdrop} pointerEvents="none">{backdrop}</View> : null}
      {pane ? (
        <ScrollView
          style={[styles.pane, { width: pane.width }]}
          contentContainerStyle={{ paddingLeft: bleed ? 0 : pane.left, paddingBottom: insets.bottom + chromeInset }}
          showsVerticalScrollIndicator={false}>
          {header}
        </ScrollView>
      ) : null}
      <View style={[styles.list, pane && { paddingTop: insets.top + space.xs, paddingRight: pane.right }]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flex: 1, flexDirection: 'row' },
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden' },
  pane: { flexGrow: 0 },
  list: { flex: 1, minWidth: 0 },
});
