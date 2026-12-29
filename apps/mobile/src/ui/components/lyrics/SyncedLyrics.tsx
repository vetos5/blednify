import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, useWindowDimensions, View, type ScrollViewInstance, type ViewStyle } from 'react-native';
import Animated, { useAnimatedRef, useAnimatedStyle, useDerivedValue, useReducedMotion, useScrollOffset, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';

import { player, useActiveLyric, useLite, type LyricLine } from '@/core';
import { guessWords } from '@/core/lyrics-pure';
import { useLyricsPrefs, type LyricsSize } from '@/core/lyrics-prefs';
import { Text } from '@/ui/components/Text';
import { haptics } from '@/ui/haptics';
import { followOffset, lyricEdgeOpacity } from '@/ui/layout-pure';
import { makeStyles, space } from '@/ui/theme';
import { isTv } from '@/ui/tv/tv';
import { TV_TYPE_SCALE } from '@/ui/tv/tv-pure';

import { useLyricClock } from './useLyricClock';
import { WordLine } from './WordLine';

/** After the user scrolls by hand, wait this long before following the song again. */
const USER_SCROLL_HOLD_MS = 3500;

export const SIZES: Record<LyricsSize, { font: number; line: number }> = {
  s: { font: 21, line: 28 },
  m: { font: 26, line: 34 },
  l: { font: 32, line: 42 },
};

/** The chosen text size, a step larger on a TV across the room. */
export function lyricSize(size: LyricsSize): { font: number; line: number } {
  const { font, line } = SIZES[size];
  return isTv ? { font: Math.round(font * TV_TYPE_SCALE), line: Math.round(line * TV_TYPE_SCALE) } : { font, line };
}

/** RN draws `filter: blur` on Android 12 and later and on the web, not on iOS. */
export const CAN_BLUR = Platform.OS === 'web' || (Platform.OS === 'android' && Number(Platform.Version) >= 31);

export function SyncedLyrics({
  lines: given,
  credit,
  onPick,
  fadeBottom = false,
}: {
  lines: LyricLine[];
  credit: React.ReactNode;
  onPick: (i: number) => void;
  fadeBottom?: boolean;
}) {
  const styles = useStyles();
  const { height } = useWindowDimensions();
  const size = useLyricsPrefs((p) => p.size);
  const align = useLyricsPrefs((p) => p.align);
  const blurPref = useLyricsPrefs((p) => p.blur);
  const lite = useLite();
  const reduced = useReducedMotion();
  // Not under Fewer effects: a view for every word of every song is work a slow phone can do without.
  const guess = useLyricsPrefs((p) => p.guessWords) && !lite;
  const lines = useMemo(() => (guess ? guessWords(given) : given), [guess, given]);
  const calm = lite || reduced;
  const blur = blurPref && CAN_BLUR && !lite;
  const duet = lines.some((l) => l.voice === 2);
  const clock = useLyricClock(!calm && lines.some((l) => l.words || l.back?.words));

  const scroll = useAnimatedRef<ScrollViewInstance>();
  const scrollY = useScrollOffset(fadeBottom ? scroll : null);
  const ys = useRef<number[]>([]);
  const heights = useRef<number[]>([]);
  const holdUntil = useRef(0);
  /** A finger moved the page: only then does its coasting count as the user's. */
  const touched = useRef(false);
  const releaseTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** The user is reading around: nothing is blurred meanwhile. */
  const [browsing, setBrowsing] = useState(false);
  const laidOut = useRef(0);
  /** All lines measured: the first follow waits for this so it can jump straight to the line, without a sweep. */
  const [ready, setReady] = useState(false);
  const placed = useRef(false);
  const [viewportH, setViewportH] = useState(height * 0.6);
  // A short feather also covers credits and exceptionally tall verses at the edge.
  const fade = fadeBottom ? space.lg : 0;
  const mask = Platform.OS === 'web' && fade ? `linear-gradient(to top, transparent, #000 ${fade}px)` : null;
  const active = useActiveLyric(lines);
  const activeMs = lines[active]?.timeMs;
  // Lines sung at the same time light up together; the page follows the first of them.
  const target = active < 0 ? 0 : lines.findIndex((l) => l.timeMs === activeMs);

  const follow = (animated: boolean) => {
    const y = ys.current[target];
    if (y === undefined) return false;
    // Android and iOS end this glide with onMomentumScrollEnd too.
    touched.current = false;
    scroll.current?.scrollTo({ y: Math.max(0, y - followOffset(viewportH, heights.current[target] ?? 0)), animated });
    return true;
  };

  useEffect(() => {
    if (Date.now() < holdUntil.current) return;
    // Opening mid-song lands on the current line at once; after that, glide line to line.
    if (follow(placed.current)) placed.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follow reads refs; re-run when the line changes or the user lets go
  }, [target, viewportH, ready, browsing]);

  useEffect(() => () => clearTimeout(releaseTimer.current), []);

  const measure = (i: number, y: number, h: number) => {
    const before = ys.current[i];
    if (before === undefined && ++laidOut.current === lines.length) setReady(true);
    ys.current[i] = y;
    heights.current[i] = h;
    // Another text size or alignment moved the current line.
    if (i === target && before !== undefined && before !== y && Date.now() >= holdUntil.current) follow(false);
  };

  const hold = () => {
    touched.current = true;
    holdUntil.current = Date.now() + USER_SCROLL_HOLD_MS;
    setBrowsing(true);
    clearTimeout(releaseTimer.current);
    releaseTimer.current = setTimeout(() => {
      holdUntil.current = 0;
      setBrowsing(false);
    }, USER_SCROLL_HOLD_MS);
  };

  const seek = (i: number) => {
    haptics.select();
    holdUntil.current = 0;
    setBrowsing(false);
    player.seekTo(Math.max(0, lines[i].timeMs));
    player.play();
  };

  return (
    <ScrollView
      ref={scroll}
      style={[styles.flex, fadeBottom && styles.bottomGap, mask && ({ maskImage: mask, WebkitMaskImage: mask } as ViewStyle)]}
      fadingEdgeLength={Platform.OS === 'android' ? { start: 0, end: fade } : undefined}
      contentContainerStyle={[styles.lines, { paddingBottom: viewportH * 0.6 }]}
      showsVerticalScrollIndicator={false}
      onLayout={(e) => setViewportH(e.nativeEvent.layout.height)}
      onScrollBeginDrag={hold}
      onMomentumScrollEnd={() => {
        if (touched.current) hold();
      }}
      onScrollEndDrag={hold}
      // The web has no drag events for a wheel.
      {...(Platform.OS === 'web' ? ({ onWheel: hold, onTouchMove: hold } as object) : null)}>
      {lines.map((l, i) => (
        <SyncedLine
          key={i}
          index={i}
          line={l}
          state={l.timeMs === activeMs ? 'active' : i < active ? 'past' : 'future'}
          nextMs={lines.find((n, j) => j > i && n.timeMs > l.timeMs)?.timeMs}
          side={duet && l.voice === 2 ? 'right' : duet && l.voice === 1 ? 'left' : align}
          duet={duet}
          size={size}
          calm={calm}
          scrollY={scrollY}
          viewportH={fadeBottom ? viewportH : 0}
          blur={blur && !browsing && l.timeMs !== activeMs ? Math.min(3, Math.max(1, Math.abs(i - active))) : 0}
          clock={clock}
          onPress={seek}
          onLongPress={onPick}
          onMeasure={measure}
        />
      ))}
      {credit}
    </ScrollView>
  );
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type LineState = 'past' | 'active' | 'future';
const OPACITY: Record<LineState, number> = { past: 0.62, active: 1, future: 0.38 };

const SyncedLine = memo(function SyncedLine({
  index,
  line,
  state,
  nextMs,
  side,
  duet,
  size,
  calm,
  scrollY,
  viewportH,
  blur,
  clock,
  onPress,
  onLongPress,
  onMeasure,
}: {
  index: number;
  line: LyricLine;
  state: LineState;
  nextMs: number | undefined;
  side: 'left' | 'center' | 'right';
  duet: boolean;
  size: LyricsSize;
  calm: boolean;
  scrollY: SharedValue<number>;
  viewportH: number;
  blur: number;
  clock: SharedValue<number>;
  onPress: (i: number) => void;
  onLongPress: (i: number) => void;
  onMeasure: (i: number, y: number, height: number) => void;
}) {
  const styles = useStyles();
  const bounds = useSharedValue({ y: 0, height: 0 });
  // Only the row crossing the edge needs a new style on each frame of a scroll.
  const visibility = useDerivedValue(() => {
    if (!viewportH) return 1;
    const { y, height } = bounds.get();
    return lyricEdgeOpacity(y, height, scrollY.get() + viewportH, viewportH);
  });
  const edge = useAnimatedStyle(() => ({
    opacity: visibility.get(),
    pointerEvents: visibility.get() === 0 ? 'none' : 'auto',
  }));
  const o = useSharedValue(OPACITY[state]);
  const s = useSharedValue(state === 'active' ? 1 : 0.97);
  useEffect(() => {
    o.set(withTiming(OPACITY[state], { duration: 280 }));
    s.set(withTiming(state === 'active' ? 1 : 0.97, { duration: 280 }));
  }, [state, o, s]);
  const motion = useAnimatedStyle(() => ({ opacity: o.get(), transform: [{ scale: s.get() }] }));
  const { font, line: lineHeight } = lyricSize(size);
  // A background line is the same type, smaller.
  const main = line.bg ? 0.7 : 1;
  const mainStyle = [styles.line, { fontSize: font * main, lineHeight: lineHeight * main }, line.bg && styles.bg];
  const active = state === 'active';
  const under = { textAlign: side };

  return (
    <AnimatedPressable
      // A remote reads the words along; a stop on every line would bury the controls.
      accessible={!isTv}
      focusable={!isTv}
      onPress={() => onPress(index)}
      onLongPress={() => onLongPress(index)}
      delayLongPress={350}
      onLayout={(e) => {
        const { y, height } = e.nativeEvent.layout;
        bounds.set({ y, height });
        onMeasure(index, y, height);
      }}
      accessibilityRole="button"
      accessibilityLabel={[line.text, line.back?.text, line.translation].filter(Boolean).join('. ') || 'Instrumental break'}
      accessibilityState={{ selected: active }}
      // A duet keeps each singer to their side of the page.
      style={[duet && line.voice === 2 ? styles.right : duet ? styles.left : null, blur ? blurStyle(blur) : null, edge]}>
      <Animated.View
        style={[{ transformOrigin: side === 'center' ? 'center' : side === 'right' ? 'right center' : 'left center' }, motion]}>
        {line.text ? (
          <WordLine part={line} style={mainStyle} fontSize={font * main} align={side} active={active} calm={calm} nextMs={nextMs} clock={clock} />
        ) : (
          <Text style={[mainStyle, under]}>♪</Text>
        )}
        {line.back ? (
          <View style={styles.back}>
            <WordLine
              part={line.back}
              style={[styles.line, styles.bg, { fontSize: font * 0.7, lineHeight: lineHeight * 0.72 }]}
              fontSize={font * 0.7}
              align={side}
              active={active}
              calm={calm}
              nextMs={nextMs}
              clock={clock}
            />
          </View>
        ) : null}
        {line.romanized ? <Text style={[styles.sub, styles.romanized, { fontSize: font * 0.62, lineHeight: lineHeight * 0.66 }, under]}>{line.romanized}</Text> : null}
        {line.translation ? <Text style={[styles.sub, { fontSize: font * 0.66, lineHeight: lineHeight * 0.7 }, under]}>{line.translation}</Text> : null}
      </Animated.View>
    </AnimatedPressable>
  );
});

const blurStyle = (step: number): ViewStyle =>
  (Platform.OS === 'web' ? { filter: `blur(${step * 0.9}px)` } : { filter: [{ blur: step * 1.2 }] }) as ViewStyle;

const useStyles = makeStyles((colors) => ({
  flex: { flex: 1 },
  bottomGap: { marginBottom: space.md },
  lines: { paddingHorizontal: space.xl, paddingTop: space.lg, gap: space.lg },
  line: { color: colors.white, fontWeight: '800', letterSpacing: -0.4 },
  bg: { fontWeight: '700', opacity: 0.8 },
  back: { marginTop: space.xxs },
  sub: { color: colors.white, fontWeight: '600', opacity: 0.72, marginTop: space.xxs },
  romanized: { fontStyle: 'italic' },
  left: { paddingRight: space.xxl },
  right: { paddingLeft: space.xxl },
}));
