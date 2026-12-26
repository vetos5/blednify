import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useEffect, useRef, useState, type ComponentRef, type ReactElement, type ReactNode, type Ref } from 'react';
import { Platform, ScrollView, View, type ScrollViewProps } from 'react-native';
import Animated, {
  interpolate,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedStyle,
  useScrollOffset,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { makeStyles, useColors, withAlpha } from '../theme';
import { Backdrop } from './Backdrop';

/** How far content scrolls before the scrim is fully in. */
const FADE_PX = 24;
/** Below the status bar a soft shadow runs on this far, so content isn't cut at a hard edge. */
const TAIL_PX = 20;
/** Where the tail starts: the bg shade over a flat background, a sky or glow, and a custom surface (the player's art). */
const TAIL_ALPHA = 0.5;
const TAIL_ALPHA_OVER_BACKDROP = 0.12;
const TAIL_ALPHA_OVER_COVER = 0.05;
/** How long a lazy copy stays mounted after scrolling back to the top, so flicking around the top doesn't remount it. */
const UNMOUNT_AFTER_MS = 1500;
/** When a page's copy is mounted (invisible) after the page lays out: after its opening transition, before a fling. */
const WARM_AFTER_MS = 400;

type ScrollNode = ComponentRef<typeof ScrollView>;
type ScrollComponent = (props: ScrollViewProps & { ref?: Ref<ScrollNode> }) => ReactElement;

/**
 * Scroll wiring for FlashList pages (album, playlist, artist), which can't take a Reanimated scroll handler (the list
 * needs its own JS onScroll): pass `renderScrollComponent` to the list. The scroll offset is read on the UI thread
 * from the list's native scroll view (`useScrollOffset`), so the band moves in the same frame as the content. A JS
 * onScroll ran a frame or two behind native, and the first frames of a fast fling showed the cover or title under
 * the clock before the band came in. Only the first FADE_PX matter, so past that nothing is written.
 *
 * `follow` also tracks the offset itself up to that many px (`offsetY`), for a band that copies a background which
 * scrolls with the content (a detail page's cover glow): past it the copy no longer changes, so writes stop again.
 */
export function useScrimScroll(follow = 0): {
  scrollY: SharedValue<number>;
  offsetY: SharedValue<number>;
  renderScrollComponent: ScrollComponent;
} {
  const scrollY = useSharedValue(0);
  const offsetY = useSharedValue(0);
  const scrollRef = useAnimatedRef<ScrollNode>();
  const raw = useScrollOffset(scrollRef);
  useAnimatedReaction(
    () => Math.max(raw.get(), 0),
    (at) => {
      const y = Math.min(at, FADE_PX);
      if (scrollY.get() !== y) scrollY.set(y);
      // 0 when the background no longer scrolls with the list (the header moved to its own column on rotating).
      const o = Math.min(at, follow);
      if (offsetY.get() !== o) offsetY.set(o);
    },
  );
  // FlashList calls this as a plain function with its own ref, on every list render; the scroll view gets both refs
  // through a stable callback (ScrollWithRefs), so the UI-thread scroll listener isn't re-registered on each render.
  // Stable per page (the list rebuilds its scroller when it changes).
  const renderScrollComponent = useCallback<ScrollComponent>(
    ({ ref, ...props }) => <ScrollWithRefs {...props} outerRef={ref} innerRef={scrollRef} />,
    [scrollRef],
  );
  return { scrollY, offsetY, renderScrollComponent };
}

function assignRef<T>(ref: Ref<T> | undefined, node: T | null) {
  if (typeof ref === 'function') ref(node);
  else if (ref) (ref as { current: T | null }).current = node;
}

function ScrollWithRefs({
  outerRef,
  innerRef,
  ...props
}: ScrollViewProps & { outerRef?: Ref<ScrollNode>; innerRef: (node: ScrollNode | null) => unknown }) {
  const setRef = useCallback(
    (node: ScrollNode | null) => {
      innerRef(node);
      assignRef(outerRef, node);
    },
    [outerRef, innerRef],
  );
  return <ScrollView {...props} ref={setRef} />;
}

/**
 * Keeps the clock and status icons readable over scrolled content. The band behind the status bar is the screen's own
 * background drawn again (colors.bg plus the theme Backdrop, or the `surface` passed in, such as the player's
 * art-tinted cover or a detail page's cover glow at its scroll offset) and clipped to the status bar, so it is opaque
 * (nothing ghosts behind the clock) yet matches what is around it instead of laying a flat slab over a star sky, glow
 * or cover. It fades in as soon as anything scrolls under it (invisible at the top, so the first frame looks as
 * designed), and a short soft tail keeps the cut from reading as a hard line. Decorative and touch-transparent.
 * Native only: the web app has no status bar.
 *
 * Render it as a direct child of the screen root (the same box the background fills), so the copy lines up.
 *
 * On a page the copy is mounted, fully transparent (nothing is drawn at opacity 0), shortly after the page lays out and
 * stays: mounting it on the first scroll left a fast fling with the cover under the clock for a few frames, then a
 * band too dark while the glow image decoded. With `lazy` (the player, whose copy is a second full-size blurred cover
 * that would be redone on every song change) it is mounted only while something is scrolled under the clock and
 * lingers briefly after returning to the top, so scrolling about the top doesn't remount it every time.
 */
export function StatusBarScrim({
  scrollY,
  surface,
  lazy = false,
}: {
  scrollY: SharedValue<number>;
  surface?: ReactNode;
  lazy?: boolean;
}) {
  const styles = useStyles();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  // The background is laid out against the whole screen root; its copy must be too, or a glow or cover would shift.
  const [rootH, setRootH] = useState(0);
  const [mounted, setMounted] = useState(false);
  const unmountTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onScrolledChange = useCallback((scrolled: boolean) => {
    if (unmountTimer.current) clearTimeout(unmountTimer.current);
    unmountTimer.current = null;
    if (scrolled) setMounted(true);
    else if (lazy) unmountTimer.current = setTimeout(() => setMounted(false), UNMOUNT_AFTER_MS);
  }, [lazy]);
  const laidOut = rootH > 0;
  useEffect(() => {
    if (lazy || !laidOut) return;
    const t = setTimeout(() => setMounted(true), WARM_AFTER_MS);
    return () => clearTimeout(t);
  }, [lazy, laidOut]);
  useEffect(
    () => () => {
      if (unmountTimer.current) clearTimeout(unmountTimer.current);
    },
    [],
  );
  useAnimatedReaction(
    () => scrollY.get() > 0,
    (now, before) => {
      // The first run (before === null) only matters if the screen opens already scrolled.
      if (now !== (before ?? false)) scheduleOnRN(onScrolledChange, now);
    },
  );
  const shown = useAnimatedStyle(() => ({ opacity: interpolate(scrollY.get(), [0, FADE_PX], [0, 1], 'clamp') }));
  // The tail is a plain shade, not part of the copy, so it is all that marks the band's edge. A flat background takes
  // the full bg shade. Over a sky it is light, or it would draw a stripe under the clock where nothing is scrolled, and
  // on a dark sky it is black rather than bg: black only darkens, so the stripe keeps the sky's hue instead of tinting a
  // warm sky (Starry night's gold glow) towards the cool bg. A surface copy (the player's art, a detail page's glow)
  // already matches what is under it, so there the tail only hints at the edge.
  const tailAlpha = surface ? TAIL_ALPHA_OVER_COVER : colors.backdrop !== 'none' ? TAIL_ALPHA_OVER_BACKDROP : TAIL_ALPHA;
  const tailShade = !surface && colors.backdrop !== 'none' && !colors.isLight ? colors.black : colors.bg;
  if (Platform.OS === 'web' || insets.top <= 0) return null;
  return (
    <View
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      style={styles.root}
      onLayout={(e) => setRootH(Math.round(e.nativeEvent.layout.height))}>
      {laidOut && mounted ? (
        <Animated.View
          // While it fades in, the band must blend in as one picture. Without an offscreen layer Android fades each
          // child on its own (bg, sky, cover, its veil), and the stack came out up to 12 levels darker than the page.
          needsOffscreenAlphaCompositing
          style={[styles.band, { height: insets.top + TAIL_PX }, shown]}>
          <View style={[styles.slice, { height: insets.top }]}>
            <View style={[styles.slice, { height: rootH, backgroundColor: colors.bg }]}>{surface ?? <Backdrop still />}</View>
          </View>
          <LinearGradient colors={[withAlpha(tailShade, tailAlpha), withAlpha(tailShade, 0)]} style={[styles.tail, { top: insets.top }]} />
        </Animated.View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  root: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  band: { position: 'absolute', top: 0, left: 0, right: 0 },
  slice: { position: 'absolute', top: 0, left: 0, right: 0, overflow: 'hidden' },
  tail: { position: 'absolute', left: 0, right: 0, height: TAIL_PX },
}));
