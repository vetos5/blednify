import { createContext, use, useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import { BackHandler, Keyboard, Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, ScrollView, usePanGesture, type PanGesture } from 'react-native-gesture-handler';
import Animated, { Easing, interpolate, useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { DesktopSheetHost } from '../desktop/DesktopSheetHost';
import { Pressable as WebPressable } from '../desktop/web';
import { haptics } from '../haptics';
import { useIsWide, useScreenShape } from '../layout';
import { sheetBox } from '../layout-pure';
import { closeSheet, useOverlay } from '../overlay';
import { makeStyles, radius, space, useColors, webLayer } from '../theme';
import { TvFocusScope } from '../tv/FocusScope';
import { isTv } from '../tv/tv';
import { Artwork } from './Artwork';
import { Icon, type IconName } from './Icon';
import { SheetPressBoundary } from './SheetPressBoundary';
import { Text } from './Text';
import { TopLayer } from './TopLayer';

const OPEN_SPRING = { damping: 26, stiffness: 300, mass: 0.9 };

/** Lets scrollable sheet content cooperate with the drag-to-dismiss pan (see `SheetScrollView`). */
const SheetGesture = createContext<{ pan: PanGesture; scrollY: SharedValue<number> } | null>(null);

/**
 * Global bottom sheet host (mounted once in the root layout). Content is pushed with `showSheet(<…/>)`.
 * The wide layout shows the same content as a context menu or a dialog instead (`DesktopSheetHost`).
 */
export function ActionSheetHost() {
  return useIsWide() ? <DesktopSheetHost /> : <BottomSheetHost />;
}

/** Built on Reanimated + Gesture Handler: drag down / tap scrim / back button to dismiss. */
function BottomSheetHost() {
  const styles = useStyles();
  const sheet = useOverlay((s) => s.sheet);
  const [rendered, setRendered] = useState(sheet);
  const { width: screenW, height: screenH } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const shape = useScreenShape();
  const box = sheetBox(shape, screenW, screenH, insets);
  /** The most the sheet may take with the keyboard up, so its top never leaves the screen. */
  const aboveKeyboard = screenH - insets.top - 8;
  const offset = useSharedValue(screenH);
  const keyboard = useSharedValue(0);
  /** Scroll offset of the sheet's inner `SheetScrollView` (0 when there is none). */
  const scrollY = useSharedValue(0);
  /** The current drag started while the inner list was scrolled, so it belongs to the list. */
  const listDrag = useSharedValue(false);

  // Mount new content immediately; keep old content mounted while animating out.
  if (sheet && sheet !== rendered) setRendered(sheet);

  useEffect(() => {
    if (sheet) {
      offset.set(withSpring(0, OPEN_SPRING));
    } else {
      offset.set(
        withTiming(screenH, { duration: 220, easing: Easing.in(Easing.quad) }, (done) => {
          if (done) scheduleOnRN(setRendered, null);
        }),
      );
    }
  }, [sheet, offset, screenH]);

  useEffect(() => {
    if (!sheet) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      closeSheet();
      return true;
    });
    return () => sub.remove();
  }, [sheet]);

  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const a = Keyboard.addListener(showEvt, (e) => {
      keyboard.set(withTiming(e.endCoordinates.height, { duration: e.duration || 220 }));
    });
    const b = Keyboard.addListener(hideEvt, (e) => {
      keyboard.set(withTiming(0, { duration: e.duration || 200 }));
    });
    return () => {
      a.remove();
      b.remove();
    };
  }, [keyboard]);

  const pan = usePanGesture({
    activeOffsetY: 8,
    failOffsetX: [-24, 24],
    onActivate: () => {
      'worklet';
      listDrag.set(scrollY.get() > 0);
    },
    onUpdate: (e) => {
      'worklet';
      if (!listDrag.get()) offset.set(Math.max(0, e.translationY));
    },
    onDeactivate: (e) => {
      'worklet';
      if (listDrag.get()) return;
      if (e.translationY > 110 || e.velocityY > 900) {
        scheduleOnRN(closeSheet);
      } else {
        offset.set(withSpring(0, OPEN_SPRING));
      }
    },
  });

  // The keyboard lift is a layout prop, not a transform: on Android touches are hit-tested against the
  // un-transformed layout, so a translated sheet left its buttons unreachable behind the keyboard.
  const sheetStyle = useAnimatedStyle(() => ({
    bottom: keyboard.get(),
    maxHeight: Math.min(box.maxHeight, aboveKeyboard - keyboard.get()),
    transform: [{ translateY: offset.get() }],
  }));
  const scrimStyle = useAnimatedStyle(() => ({
    opacity: interpolate(offset.get(), [0, screenH * 0.5], [1, 0], 'clamp'),
  }));

  if (!rendered) return null;

  return (
    <TopLayer gestures>
      <View style={StyleSheet.absoluteFill} pointerEvents={sheet ? 'auto' : 'none'}>
        {/* A TV's remote stays inside the sheet until it closes. */}
        <TvFocusScope trap active={!!sheet} style={StyleSheet.absoluteFill}>
        <SheetPressBoundary key={Platform.OS === 'web' ? rendered.id : undefined}>
          <Animated.View style={[StyleSheet.absoluteFill, styles.scrim, scrimStyle]}>
            {/* Back closes it there: a stop for the remote over the whole screen would only be lost. */}
            <Pressable style={StyleSheet.absoluteFill} accessible={!isTv} focusable={!isTv} onPress={closeSheet} accessibilityRole="button" accessibilityLabel="Close" />
          </Animated.View>
          <GestureDetector gesture={pan}>
            <Animated.View
              accessibilityViewIsModal
              role="dialog"
              aria-modal
              style={[
                styles.sheet,
                shape.row && styles.sheetColumn,
                { left: box.left, right: box.right, paddingBottom: insets.bottom + space.sm },
                sheetStyle,
              ]}>
              <View style={styles.grabber} />
              <SheetGesture value={{ pan, scrollY }}>
                {/* Content taller than the sheet scrolls, on any screen and without remounting on rotation. */}
                <SheetScrollView key={rendered.id} style={styles.body} keyboardShouldPersistTaps="always">
                  {rendered.content}
                </SheetScrollView>
              </SheetGesture>
            </Animated.View>
          </GestureDetector>
        </SheetPressBoundary>
        </TvFocusScope>
      </View>
    </TopLayer>
  );
}

/**
 * Scrollable sheet content. Runs alongside the dismiss pan: a downward drag scrolls the list while it is
 * scrolled, and only drags the sheet once the list is at the top.
 */
export function SheetScrollView(props: ComponentProps<typeof ScrollView>) {
  const ctx = use(SheetGesture);
  const scrollY = ctx?.scrollY;
  useEffect(() => {
    scrollY?.set(0);
    return () => scrollY?.set(0);
  }, [scrollY]);
  return (
    <ScrollView
      bounces={false}
      overScrollMode="never"
      {...props}
      simultaneousWith={ctx?.pan}
      scrollEventThrottle={16}
      onScroll={(e) => {
        scrollY?.set(e.nativeEvent.contentOffset.y);
        props.onScroll?.(e);
      }}
    />
  );
}

/**
 * The height cap for a list inside a sheet. On a turned phone there is none: the whole sheet scrolls instead of a
 * list a few rows high inside it.
 */
export function useSheetListHeight(max: number): number | undefined {
  return useScreenShape().short ? undefined : max;
}

export function SheetHeader({
  title,
  subtitle,
  artworkUri,
  artworkLabel,
}: {
  title: string;
  subtitle?: string;
  artworkUri?: string | null;
  artworkLabel?: string;
}) {
  const styles = useStyles();
  return (
    <View style={styles.header}>
      {artworkUri !== undefined ? <Artwork uri={artworkUri} label={artworkLabel ?? title} size={48} /> : null}
      <View style={styles.headerMeta}>
        <Text variant="subheading" numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="caption" numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

export type SheetActionProps = {
  icon: IconName;
  label: string;
  /** A second line, where the label alone doesn't tell two actions apart. */
  caption?: string;
  onPress: () => void;
  destructive?: boolean;
  iconColor?: string;
  /** Keep the sheet open after pressing (e.g. to switch to a sub-view). */
  keepOpen?: boolean;
  trailing?: ReactNode;
};

export function SheetAction({ icon, label, caption, onPress, destructive, iconColor, keepOpen, trailing }: SheetActionProps) {
  const styles = useStyles();
  const colors = useColors();
  const wide = useIsWide();
  const color = destructive ? colors.danger : colors.text;
  return (
    <WebPressable
      accessibilityRole="button"
      android_ripple={{ color: colors.ripple }}
      style={({ pressed, hovered, focused }) => [
        styles.action,
        wide && styles.actionWide,
        !!caption && styles.actionCaptioned,
        (pressed || hovered || focused) && styles.actionPressed,
      ]}
      onPress={() => {
        haptics.select();
        if (!keepOpen) closeSheet();
        onPress();
      }}>
      <Icon name={icon} size={wide ? 18 : 22} color={destructive ? colors.danger : (iconColor ?? colors.textSecondary)} />
      <View style={styles.actionMeta}>
        <Text variant="body" color={color} style={wide && styles.actionLabelWide} numberOfLines={1}>
          {label}
        </Text>
        {caption ? <Text variant="caption" numberOfLines={2}>{caption}</Text> : null}
      </View>
      {trailing}
    </WebPressable>
  );
}

const useStyles = makeStyles((colors) => ({
  scrim: { backgroundColor: colors.scrim },
  sheet: {
    ...webLayer,
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    paddingTop: space.sm,
    overflow: 'hidden',
  },
  sheetColumn: { borderLeftWidth: StyleSheet.hairlineWidth, borderRightWidth: StyleSheet.hairlineWidth },
  body: { flexGrow: 0 },
  grabber: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: colors.surface3, marginBottom: space.sm },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    marginBottom: space.xs,
  },
  headerMeta: { flex: 1, minWidth: 0, gap: 2 },
  action: { height: 52, flexDirection: 'row', alignItems: 'center', gap: space.lg, paddingHorizontal: space.xl },
  actionWide: { height: 38, gap: space.md, paddingHorizontal: space.md, marginHorizontal: space.xs, borderRadius: radius.sm },
  actionPressed: { backgroundColor: colors.pressed },
  actionLabelWide: { fontSize: 14 },
  actionMeta: { flex: 1, minWidth: 0 },
  actionCaptioned: { height: 'auto', minHeight: 52, paddingVertical: space.sm },
}));
