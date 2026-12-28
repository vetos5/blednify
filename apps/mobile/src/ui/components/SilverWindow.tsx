import type { ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';

import { useIsWide } from '../layout';
import { darkVariantOf, gradientFill, LcdScope, makeStyles, METAL_FRAME_ANGLE, metalOf, SILVER_EDGE_WIDTH, space, useColors } from '../theme';
import { MetalTitleBar } from './deck/parts';

/** Height of a window's title bar. */
const TITLE_HEIGHT = 18;

/** Whether sections are drawn as metal windows: the Silver theme on a phone. False inside a window, so they never nest. */
export function useSilverWindows(): boolean {
  const silver = useColors().silver;
  return !useIsWide() && silver;
}

type WindowProps = {
  title: string;
  /** A link at the title bar's right end ("See all"). */
  actionLabel?: string;
  onAction?: () => void;
  /** What the window holds: a lit LCD (lists, readouts) or a metal plate (covers, tiles). */
  body?: 'lcd' | 'plate';
  /** Takes the height left on the screen, for a list that scrolls inside. */
  fill?: boolean;
  /** No bottom edge: something below closes the window (the Library's chips, the deck). */
  open?: boolean;
  /** Leaves the title bar out, where every bit of height counts. */
  untitled?: boolean;
  /** Outer margins. */
  style?: StyleProp<ViewStyle>;
  /** Padding of the body. */
  bodyStyle?: StyleProp<ViewStyle>;
  children: ReactNode;
};

/**
 * Silver on a phone: a section as a window of an early-2000s player, with a title bar and a metal frame between two dark
 * edges. Every other look gets just the children, so callers draw their usual heading themselves (`useSilverWindows`).
 *
 * The frames are borders, never fills under the content: a list covers them, and each fill under it is paid per frame.
 */
export function SilverWindow({ title, actionLabel, onAction, body = 'lcd', fill, open, untitled, style, bodyStyle, children }: WindowProps) {
  const styles = useStyles();
  if (!useSilverWindows()) return children;
  const flex = fill ? styles.fill : null;
  return (
    <View style={[styles.window, flex, style]}>
      {untitled ? null : <MetalTitleBar title={title} height={TITLE_HEIGHT} round="sides" actionLabel={actionLabel} onAction={onAction} />}
      <View style={[styles.edge, flex, open && styles.open, untitled && styles.topped]}>
        <View style={[styles.metal, flex, open && styles.open]}>
          <View style={[styles.body, flex, body === 'lcd' ? styles.lcd : styles.plate, open && styles.open, bodyStyle]}>
            {body === 'lcd' ? <LcdScope>{children}</LcdScope> : children}
          </View>
        </View>
      </View>
    </View>
  );
}

/**
 * A whole page in one window under the status bar (album, playlist, artist). The content is told there is no status bar
 * above it, so its header, back button and scrim need no special case.
 */
export function SilverPageWindow({ title, children }: { title: string; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  if (!useSilverWindows()) return children;
  return (
    <SilverWindow title={title} fill open style={{ marginTop: insets.top + space.xs }}>
      <SafeAreaInsetsContext.Provider value={{ ...insets, top: 0 }}>{children}</SafeAreaInsetsContext.Provider>
    </SilverWindow>
  );
}

/** Silver: a plate of metal in the windows' frame, without a title bar (cards, the search field). */
export function MetalCard({ style, children }: { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={[styles.card, style]}>
      <View style={styles.cardPlate}>{children}</View>
    </View>
  );
}

const FRAME = 5;

const useStyles = makeStyles((colors) => ({
  window: { marginHorizontal: space.sm },
  fill: { flex: 1 },
  edge: { borderColor: metalOf(colors).edge, borderWidth: SILVER_EDGE_WIDTH, borderTopWidth: 0 },
  metal: { borderColor: colors.surface2, borderWidth: FRAME },
  body: { borderColor: metalOf(colors).edge, borderWidth: SILVER_EDGE_WIDTH },
  open: { borderBottomWidth: 0 },
  topped: { borderTopWidth: SILVER_EDGE_WIDTH },
  lcd: { backgroundColor: darkVariantOf(colors).bg },
  plate: gradientFill(metalOf(colors).plate),
  card: { borderRadius: 10, borderWidth: SILVER_EDGE_WIDTH, borderColor: metalOf(colors).edge, padding: FRAME - 1, ...gradientFill(metalOf(colors).frame, METAL_FRAME_ANGLE) },
  cardPlate: { borderRadius: 5, borderWidth: SILVER_EDGE_WIDTH, borderColor: metalOf(colors).edge, overflow: 'hidden', ...gradientFill(metalOf(colors).plate) },
}));
