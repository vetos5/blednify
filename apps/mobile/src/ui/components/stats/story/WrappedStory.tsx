import { useCallback, useEffect, useEffectEvent, useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import type { AppTrack, Summary } from '@/core';
import { BrandMark } from '@/ui/components/BrandMark';
import { IconButton } from '@/ui/components/IconButton';
import { Loading } from '@/ui/components/Loading';
import { Grain, useFxReady } from '@/ui/components/stats/fx';
import { Text } from '@/ui/components/Text';
import { haptics } from '@/ui/haptics';
import { storyStage } from '@/ui/layout-pure';
import { isTv, useTvCapture, useTvKeys } from '@/ui/tv/tv';

import { buildCards, type CardSpec } from './cards';
import { CHROME, INK, type CardProps } from './kit';

/** Card change: the new card wipes up from the bottom while the old one sinks back. */
const SWAP_MS = 460;
const SWAP_EASING = Easing.bezier(0.22, 1, 0.36, 1);
/** How far a card that is being covered sinks back, and how dark it gets. */
const RECEDE_SCALE = 0.08;
const RECEDE_DIM = 0.62;
/** The incoming card's content travels this share of the wipe (1 = pure wipe, 0 = slide). */
const WIPE = 0.55;
/** Without Skia's web runtime after this long, start anyway on the gradient fallbacks. */
const FX_WAIT_MS = 2_500;
/** A remote's left and right turn the cards, in place of the tap zones. */
const TV_KEYS = isTv ? ['left', 'right'] : [];

type Visit = { index: number; id: number };
type Nav = { cur: Visit; prev: Visit | null; dir: 1 | -1 };
type Role = 'still' | 'enter' | 'recede' | 'return' | 'exit';

export type WrappedStoryProps = {
  summary: Summary;
  /** What the range is called: "2026", "December", "Last 30 days"… */
  title: string;
  /** Top songs as tracks (covers), in summary order. */
  tracks: AppTrack[];
  /** Each top artist's top song (its cover stands in for the artist), in summary order. */
  artists: AppTrack[];
  onClose: () => void;
};

/**
 * The Wrapped story: full-screen cards with procedural backgrounds that play one after another. Tap the right side
 * for the next card, the left third for the previous one, hold to pause. The last card is the shareable summary.
 * Only the current card (and, during a change, the outgoing one) is mounted: each card's animations start when it
 * mounts and its background stops with it.
 */
export function WrappedStory({ summary, title, tracks, artists, onClose }: WrappedStoryProps) {
  const insets = useSafeAreaInsets();
  const win = useWindowDimensions();
  const [area, setArea] = useState<{ width: number; height: number } | null>(null);
  const areaW = area?.width ?? win.width;
  const areaH = area?.height ?? win.height;
  const { width: boxW, height: boxH, scale } = storyStage(areaW, areaH);
  const box = useMemo(() => ({ width: boxW, height: boxH }), [boxW, boxH]);

  const cards = useMemo(() => buildCards(summary), [summary]);
  const last = cards.length - 1;
  const [nav, setNav] = useState<Nav>({ cur: { index: 0, id: 0 }, prev: null, dir: 1 });
  const [paused, setPaused] = useState(false);
  const progress = useSharedValue(0);
  const swap = useSharedValue(1);
  const ready = useStoryReady();
  const index = Math.min(nav.cur.index, last);
  const id = nav.cur.id;
  const cardMs = cards[index].ms;

  const go = (to: number, dir?: 1 | -1) => {
    const target = Math.max(0, to);
    if (target > last) return;
    haptics.select();
    cancelAnimation(progress);
    progress.set(0);
    cancelAnimation(swap);
    if (target === nav.cur.index) {
      // Back on the first card: play it again from the start.
      swap.set(1);
      setNav({ cur: { index: target, id: nav.cur.id + 1 }, prev: null, dir: 1 });
      return;
    }
    swap.set(0);
    setNav({ cur: { index: target, id: nav.cur.id + 1 }, prev: nav.cur, dir: dir ?? (target > nav.cur.index ? 1 : -1) });
  };

  const advance = useEffectEvent((fromId: number) => {
    if (fromId === nav.cur.id) go(nav.cur.index + 1, 1);
  });

  const settle = useCallback((forId: number) => setNav((n) => (n.cur.id === forId && n.prev ? { ...n, prev: null } : n)), []);

  // Run the card change; the outgoing card unmounts when it's over.
  const changing = nav.prev !== null;
  useEffect(() => {
    if (!changing) return;
    swap.set(withTiming(1, { duration: SWAP_MS, easing: SWAP_EASING }, (done) => {
      if (done) scheduleOnRN(settle, id);
    }));
  }, [changing, id, swap, settle]);

  // Auto-advance: the current segment fills over the card's time, then the next card comes in.
  useEffect(() => {
    if (!ready) return;
    if (index >= last) {
      progress.set(1);
      return;
    }
    if (paused) return;
    const due = (forId: number) => advance(forId);
    const left = cardMs * (1 - progress.get());
    progress.set(withTiming(1, { duration: Math.max(0, left), easing: Easing.linear }, (done) => {
      if (done) scheduleOnRN(due, id);
    }));
    return () => cancelAnimation(progress);
  }, [ready, index, last, paused, cardMs, id, progress]);

  useTvCapture(TV_KEYS);
  useTvKeys((key) => {
    if (key === 'left') go(index - 1);
    else if (key === 'right') go(index + 1);
  });

  const art = useMemo(() => ({ tracks, artists }), [tracks, artists]);
  // Scaled cards still start under the progress bars and the close button, which keep their size.
  const edges = useMemo(
    () => ({ top: (insets.top + CHROME) / scale - CHROME, bottom: insets.bottom / scale }),
    [insets.top, insets.bottom, scale],
  );
  const props: CardProps = { summary, title, art, box, insets: edges, touch: 44 / scale, onReplay: () => go(0, 1) };
  const layer = (v: Visit, role: Role) => {
    const spec = cards[Math.min(v.index, last)];
    return (
      <CardLayer key={`${spec.key}#${v.id}`} role={role} swap={swap} height={box.height} spec={spec} live={role === 'still' || role === 'enter' || role === 'return'}>
        {spec.render(props)}
      </CardLayer>
    );
  };
  const cur = { index, id };
  const layers = !nav.prev
    ? [layer(cur, 'still')]
    : nav.dir === 1
      ? [layer(nav.prev, 'recede'), layer(cur, 'enter')]
      : [layer(cur, 'return'), layer(nav.prev, 'exit')];

  return (
    <View
      style={styles.root}
      onLayout={(e) => setArea({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
      <View style={[styles.frame, { width: box.width * scale }]}>
        {/* The cards at their own size, scaled about the middle of the frame when the screen is too short for it. */}
        <View
          style={[
            styles.stage,
            { width: box.width, height: box.height, left: (box.width * (scale - 1)) / 2, top: (areaH - box.height) / 2, transform: [{ scale }] },
          ]}>
          {/* Tap zones: the left third goes back, the rest forward; holding either pauses. A remote uses its arrows:
              `accessible={false}` is what keeps the focus off them on Android. */}
          <View style={[StyleSheet.absoluteFill, styles.zones]}>
            <Pressable
              accessible={!isTv}
              focusable={!isTv}
              style={styles.backZone}
              accessibilityRole="button"
              accessibilityLabel="Previous card"
              delayLongPress={220}
              onLongPress={() => setPaused(true)}
              onPressOut={() => setPaused(false)}
              onPress={() => go(index - 1)}
            />
            <Pressable
              accessible={!isTv}
              focusable={!isTv}
              style={styles.nextZone}
              accessibilityRole="button"
              accessibilityLabel="Next card"
              delayLongPress={220}
              onLongPress={() => setPaused(true)}
              onPressOut={() => setPaused(false)}
              onPress={() => go(index + 1)}
            />
          </View>
          {ready ? layers : <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="none"><Loading /></View>}
          <Grain opacity={0.085} />
        </View>
        <View style={[styles.top, { paddingTop: insets.top + 8 }, paused && styles.dimmed]} pointerEvents="box-none">
          <View style={styles.bars} pointerEvents="none">
            {cards.map((c, i) => (
              <Segment key={c.key} state={i < index ? 'done' : i > index ? 'todo' : 'now'} progress={progress} />
            ))}
          </View>
          <View style={styles.topRow} pointerEvents="box-none">
            <BrandMark size={22} />
            <Text variant="micro" color="#FFFFFF" style={styles.brand} numberOfLines={1}>
              {`ENCORE · ${title.toUpperCase()}`}
            </Text>
            <IconButton icon="close" label="Close" color="#FFFFFF" onPress={onClose} />
          </View>
        </View>
      </View>
    </View>
  );
}

/** True once the procedural backgrounds can draw (at once on phones), or after a short wait without them. */
function useStoryReady(): boolean {
  const fx = useFxReady();
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (fx) return;
    const timer = setTimeout(() => setLate(true), FX_WAIT_MS);
    return () => clearTimeout(timer);
  }, [fx]);
  return fx || late;
}

function CardLayer({
  role,
  swap,
  height,
  spec,
  live,
  children,
}: {
  role: Role;
  swap: SharedValue<number>;
  height: number;
  spec: CardSpec;
  live: boolean;
  children: ReactNode;
}) {
  const outer = useAnimatedStyle(() => {
    const t = swap.value;
    if (role === 'enter' || role === 'exit') {
      const o = role === 'enter' ? 1 - t : t;
      const r = 28 * Math.min(1, o * 5);
      return { transform: [{ translateY: o * height }, { scale: 1 }], borderRadius: r };
    }
    if (role === 'recede' || role === 'return') {
      const d = role === 'recede' ? t : 1 - t;
      return { transform: [{ translateY: 0 }, { scale: 1 - RECEDE_SCALE * d }], borderRadius: 26 * Math.min(1, d * 3) };
    }
    return { transform: [{ translateY: 0 }, { scale: 1 }], borderRadius: 0 };
  });
  const inner = useAnimatedStyle(() => {
    const o = role === 'enter' ? 1 - swap.value : role === 'exit' ? swap.value : 0;
    return { transform: [{ translateY: -o * height * (1 - WIPE) }] };
  });
  const shade = useAnimatedStyle(() => {
    const d = role === 'recede' ? swap.value : role === 'return' ? 1 - swap.value : 0;
    return { opacity: d * RECEDE_DIM };
  });
  return (
    // Web: a `box-none` anywhere inside would make its children touchable again, so only interactive cards use it.
    <Animated.View style={[styles.layer, outer]} pointerEvents={live && spec.interactive ? 'box-none' : 'none'}>
      <Animated.View style={[StyleSheet.absoluteFill, inner]} pointerEvents={live && spec.interactive ? 'box-none' : undefined}>
        {children}
      </Animated.View>
      {role === 'still' ? null : <Animated.View style={[StyleSheet.absoluteFill, styles.shade, shade]} pointerEvents="none" />}
    </Animated.View>
  );
}

function Segment({ state, progress }: { state: 'done' | 'now' | 'todo'; progress: SharedValue<number> }) {
  const fill = useAnimatedStyle(() => ({ width: `${(state === 'done' ? 1 : state === 'todo' ? 0 : progress.value) * 100}%` }));
  return (
    <View style={styles.segment}>
      <Animated.View style={[styles.segmentFill, fill]} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000', alignItems: 'center' },
  frame: { flex: 1, overflow: 'hidden', backgroundColor: '#000000' },
  stage: { position: 'absolute' },
  center: { alignItems: 'center', justifyContent: 'center' },
  zones: { flexDirection: 'row' },
  backZone: { flex: 1 },
  nextZone: { flex: 2 },
  layer: { ...StyleSheet.absoluteFill, overflow: 'hidden', backgroundColor: INK },
  shade: { backgroundColor: '#000000' },
  top: { position: 'absolute', left: 0, right: 0, top: 0, paddingHorizontal: 12, gap: 4, zIndex: 2 },
  dimmed: { opacity: 0.35 },
  bars: { flexDirection: 'row', gap: 4 },
  segment: { flex: 1, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.3)', overflow: 'hidden' },
  segmentFill: { height: '100%', backgroundColor: '#FFFFFF' },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 4 },
  brand: { flex: 1, letterSpacing: 1.2 },
});
