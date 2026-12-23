import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import { deckPalette } from '../../deck-palette';
import { haptics } from '../../haptics';
import { useSeek } from '../../seek-gesture';
import { gradientFill, makeStyles, useColors } from '../../theme';
import { Icon, type IconName } from '../Icon';
import { PressableScale } from '../PressableScale';
import { Text } from '../Text';

const EDGE = 1.5;

/** Width of the shaded ring a button sits in. */
const RING = 2;

/**
 * A window's title bar: engraved lettering between two grooves. With `round` it is the window's top edge, outlined and with
 * round corners: the window itself then needs no rounded clip, which would cost on every frame of a list scrolling in it.
 */
export function MetalTitleBar({
  title,
  height = 15,
  round,
  actionLabel,
  onAction,
}: {
  title: string;
  height?: number;
  round?: 'sides' | 'top';
  /** A link at the right end. */
  actionLabel?: string;
  onAction?: () => void;
}) {
  const styles = useStyles();
  const type = { fontSize: height > 16 ? 11 : 9.5, lineHeight: round ? height - EDGE : height };
  return (
    <View style={[styles.titleBar, { height }, round && styles.titleRound, round === 'sides' && styles.titleSides]}>
      <View style={styles.groove} />
      <Text style={[styles.titleText, type]} numberOfLines={1} maxFontSizeMultiplier={1}>
        {title}
      </Text>
      <View style={styles.groove} />
      {actionLabel && onAction ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`${actionLabel}, ${title}`} hitSlop={14} onPress={onAction}>
          <Text style={[styles.titleText, type, styles.titleAction]} numberOfLines={1} maxFontSizeMultiplier={1}>
            {`${actionLabel} ›`}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** A round chrome cap in its shaded ring; `size` is the cap's diameter. Holds any icon button. */
export function Knob({ size, children }: { size: number; children: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={[styles.ring, { width: size + RING * 2, height: size + RING * 2 }]}>
      <View style={[styles.cap, { width: size, height: size }]}>{children}</View>
    </View>
  );
}

export function KnobButton({
  icon,
  label,
  size,
  iconSize,
  lit,
  busy,
  onPress,
  children,
}: {
  icon: IconName;
  label: string;
  size: number;
  iconSize: number;
  /** The symbol takes the lit color (play / pause). */
  lit?: boolean;
  busy?: boolean;
  onPress: () => void;
  /** Drawn over the cap (a busy ring). */
  children?: ReactNode;
}) {
  const d = deckPalette(useColors());
  const slop = Math.max(0, Math.ceil((44 - size - RING * 2) / 2));
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy: !!busy }}
      // react-native-web drops accessibilityState.busy; aria-busy reaches the PWA's screen reader too.
      aria-busy={busy || undefined}
      hitSlop={slop}
      activeScale={0.92}
      onPress={() => {
        haptics.tap();
        onPress();
      }}>
      <Knob size={size}>
        <Icon name={icon} size={iconSize} color={lit ? d.glyph : d.ink} />
        {children}
      </Knob>
    </PressableScale>
  );
}

/** An indicator lamp. Green when on, like the shuffle and repeat lamps of a real player. */
export function Led({ on }: { on: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.ledBox}>
      {on ? <View style={styles.ledGlow} /> : null}
      <View style={[styles.led, on && styles.ledOn]} />
    </View>
  );
}

/** The surface of a metal pill; `lit` makes it an LCD window. */
export function useMetalPill(): { metal: ViewStyle; lit: ViewStyle } {
  const styles = useStyles();
  return { metal: styles.pill, lit: styles.pillLit };
}

/** A chrome pill with an icon and a word (Queue). */
export function PillButton({ icon, label, spoken, height, onPress }: { icon: IconName; label: string; spoken?: string; height: number; onPress: () => void }) {
  const styles = useStyles();
  const d = deckPalette(useColors());
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={spoken ?? label}
      hitSlop={{ top: 6, bottom: 6 }}
      onPress={() => {
        haptics.tap();
        onPress();
      }}
      style={[styles.pill, styles.pillRow, { height }]}>
      <Icon name={icon} size={14} color={d.glyph} strokeWidth={2.4} />
      <Text variant="caption" color={d.glyph} style={styles.pillText} maxFontSizeMultiplier={1.2}>
        {label}
      </Text>
    </PressableScale>
  );
}

const THUMB_W = 26;

/** The seek slider as a groove in the metal with a chrome slide. Moves once per playback tick, without easing between them. */
export function SeekGroove({ fallbackDurationMs, slop }: { fallbackDurationMs: number; slop: number }) {
  const styles = useStyles();
  const { gesture, slider, ratio, width } = useSeek({ fallbackDurationMs, slop, ease: false });
  const fill = useAnimatedStyle(() => ({ transform: [{ scaleX: ratio.get() }] }));
  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: ratio.get() * Math.max(0, width.get() - THUMB_W) }] }));
  return (
    <GestureDetector gesture={gesture}>
      <View style={styles.seek} {...slider}>
        <View style={styles.track}>
          <Animated.View style={[styles.fill, fill]} />
        </View>
        <Animated.View style={[styles.thumb, thumb]} />
      </View>
    </GestureDetector>
  );
}

/** Cover art behind glass in a metal frame. */
export function MetalFrame({ pad, style, children }: { pad: number; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const styles = useStyles();
  return <View style={[styles.frame, { padding: pad }, style]}>{children}</View>;
}

const useStyles = makeStyles((colors) => {
  const d = deckPalette(colors);
  const metal = { backgroundColor: d.m2, ...gradientFill([d.m1, d.m2]) };
  return {
    titleBar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 9, backgroundColor: d.t2, ...gradientFill([d.t1, `${d.t2} 40%`, d.t3]) },
    titleRound: { borderTopWidth: EDGE, borderColor: d.edge, borderTopLeftRadius: 9, borderTopRightRadius: 9 },
    titleSides: { borderLeftWidth: EDGE, borderRightWidth: EDGE },
    groove: { flex: 1, height: 3, borderRadius: 1.5, backgroundColor: d.title, opacity: 0.5 },
    titleText: { color: d.title, fontWeight: '700', letterSpacing: 1.1, textTransform: 'uppercase', includeFontPadding: false },
    titleAction: { color: '#FFFFFF' },
    ring: { borderRadius: 999, padding: RING, backgroundColor: d.m4 },
    cap: {
      borderRadius: 999,
      borderWidth: 1.5,
      borderColor: d.edge,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: d.m2,
      ...gradientFill([d.m1, `${d.m2} 55%`, d.m1]),
    },
    ledBox: { width: 12, height: 12, alignItems: 'center', justifyContent: 'center' },
    ledGlow: { position: 'absolute', top: 0, left: 0, width: 12, height: 12, borderRadius: 6, backgroundColor: d.ledGlow },
    led: { width: 7, height: 7, borderRadius: 3.5, borderWidth: 1, borderColor: d.edge, backgroundColor: d.ledOff },
    ledOn: { backgroundColor: d.ledOn },
    pill: { ...metal, borderRadius: 999, borderWidth: 1.5, borderColor: d.edge },
    pillLit: { backgroundColor: d.l2, ...gradientFill([d.l3, `${d.l2} 60%`, d.l1]), borderRadius: 999, borderWidth: 1.5, borderColor: d.edge },
    pillRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 12 },
    pillText: { fontWeight: '700' },
    seek: { height: 14, justifyContent: 'center' },
    track: { height: 5, borderRadius: 2.5, borderWidth: StyleSheet.hairlineWidth, borderColor: d.edge, backgroundColor: d.m4, overflow: 'hidden' },
    fill: { width: '100%', height: '100%', backgroundColor: d.glyph, transformOrigin: 'left' },
    thumb: { position: 'absolute', left: 0, top: 2, width: THUMB_W, height: 10, borderRadius: 5, borderWidth: 1.5, borderColor: d.edge, ...metal },
    frame: { borderRadius: 7, borderWidth: 1.5, borderColor: d.edge, backgroundColor: d.m2, ...gradientFill([d.m1, `${d.m3} 60%`, d.m2], 135) },
  };
});
