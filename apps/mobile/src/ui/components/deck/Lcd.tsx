import { useFonts } from 'expo-font';
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { formatDuration, onProgress, useProgressSeconds, type AppTrack } from '@/core';

import { deckPalette } from '../../deck-palette';
import { COLON_PATH, COLON_W, DIGIT_H, DIGIT_W, nextFrame, segmentsOf, SPECTRUM_FRAMES, spectrumStrip, spectrumWidth } from '../../lcd-pure';
import { usePlayingQuality } from '../../playing-quality';
import { gradientFill, makeStyles, useColors } from '../../theme';
import { Icon } from '../Icon';
import { Text } from '../Text';

const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' });

/**
 * The LCD's dot-matrix face (Tiny5, OFL; Latin and Cyrillic). Loaded when the first LCD mounts, so it costs nothing to
 * anyone who uses neither the Deck nor the Silver theme; the system's monospace stands in until then.
 */
function useLcdFont(): string | undefined {
  const [ready] = useFonts({ Tiny5: require('../../../../assets/fonts/Tiny5.ttf') });
  return ready ? 'Tiny5' : MONO;
}

/** The lit panel: brighter at its top, with a dark band along the bottom for the title. */
export function LcdPanel({ style, children }: { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const styles = useStyles();
  return <View style={[styles.panel, style]}>{children}</View>;
}

const Digit = memo(function Digit({ digit, height, lit, ghost }: { digit: string; height: number; lit: string; ghost: string }) {
  const w = digit === ':' ? COLON_W : DIGIT_W;
  const paths = segmentsOf(digit);
  return (
    <Svg width={(w * height) / DIGIT_H} height={height} viewBox={`0 0 ${w} ${DIGIT_H}`}>
      {digit === ':' ? (
        <Path d={COLON_PATH} fill={lit} />
      ) : (
        <>
          {paths.ghost ? <Path d={paths.ghost} fill={ghost} /> : null}
          <Path d={paths.lit} fill={lit} />
        </>
      )}
    </Svg>
  );
});

/** Time played in seven-segment digits. Re-renders once a second, and then only the digits that changed redraw. */
export function LcdClock({ height }: { height: number }) {
  const styles = useStyles();
  const d = deckPalette(useColors());
  const { positionSec } = useProgressSeconds();
  const text = formatDuration(positionSec * 1000);
  return (
    <View style={styles.clock}>
      {/* Keyed from the right, so the seconds stay the same views when the minutes gain a digit. */}
      {[...text].map((c, i) => (
        <Digit key={text.length - i} digit={c} height={height} lit={d.lit} ghost={d.ghost} />
      ))}
    </View>
  );
}

/**
 * A spectrum analyser, as decoration: a strip of ready frames behind a window, moved to another frame on each playback
 * tick (about 4 a second), in the same drawn frame as the seek thumb. Rests when paused and with reduced motion.
 */
export function Spectrum({ bars, height, playing }: { bars: number; height: number; playing: boolean }) {
  const styles = useStyles();
  const d = deckPalette(useColors());
  const reduced = useReducedMotion();
  const strip = useMemo(() => spectrumStrip(bars, height), [bars, height]);
  const width = spectrumWidth(bars);
  const x = useSharedValue(0);
  const frame = useRef(0);
  const runs = playing && !reduced;
  useEffect(() => {
    const show = (f: number) => {
      frame.current = f;
      x.set(-f * width);
    };
    if (!runs) {
      show(0);
      return;
    }
    return onProgress(() => show(nextFrame(frame.current)));
  }, [runs, width, x]);
  const moved = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  const full = width * SPECTRUM_FRAMES;
  return (
    <View style={[styles.spectrum, { width, height: height + 1 }]}>
      <Animated.View style={[{ width: full, height }, moved]}>
        <Svg width={full} height={height} viewBox={`0 0 ${full} ${height}`}>
          <Path d={strip} fill={d.lit} />
        </Svg>
      </Animated.View>
    </View>
  );
}

/** The state glyph, clock, format and analyser: the LCD's upper line. */
export function LcdReadout({ track, playing, height, bars }: { track: AppTrack; playing: boolean; height: number; bars: number }) {
  const styles = useStyles();
  const d = deckPalette(useColors());
  const font = useLcdFont();
  const { q } = usePlayingQuality(track);
  const badge = { fontFamily: font, color: d.l2 };
  return (
    <View style={styles.readout}>
      <Icon name={playing ? 'play' : 'pause'} size={10} color={d.lit} />
      <LcdClock height={height} />
      <View style={styles.badges}>
        {q.kbps ? (
          <View style={styles.badge}>
            <Text style={[styles.badgeText, badge]} maxFontSizeMultiplier={1}>
              {q.kbps}
            </Text>
          </View>
        ) : null}
        {q.kbps ? (
          <Text style={[styles.badgeText, badge, { color: d.lit }]} maxFontSizeMultiplier={1}>
            kbps
          </Text>
        ) : null}
        {q.format ? (
          <View style={styles.badge}>
            <Text style={[styles.badgeText, badge]} numberOfLines={1} maxFontSizeMultiplier={1}>
              {q.format}
            </Text>
          </View>
        ) : null}
      </View>
      <Spectrum bars={bars} height={height} playing={playing} />
    </View>
  );
}

/** px per second a long title travels, and how long it rests at each end. */
const TITLE_SPEED = 34;
const TITLE_REST_MS = 1400;

/**
 * The title in the dot-matrix face. One that doesn't fit runs to its end and back once per song, then stands still: a
 * title that ran for ever would redraw the screen all through playback.
 */
export function LcdTitle({ text, size }: { text: string; size: number }) {
  const styles = useStyles();
  const d = deckPalette(useColors());
  const font = useLcdFont();
  const reduced = useReducedMotion();
  const [box, setBox] = useState(0);
  const [width, setWidth] = useState(0);
  const over = box > 0 && width > box ? Math.ceil(width - box) : 0;
  const x = useSharedValue(0);
  useEffect(() => {
    x.set(0);
    if (!over || reduced) return;
    const run = { duration: (over / TITLE_SPEED) * 1000, easing: Easing.linear };
    x.set(withDelay(TITLE_REST_MS, withSequence(withTiming(-over, run), withDelay(TITLE_REST_MS, withTiming(0, run)))));
    return () => cancelAnimation(x);
  }, [text, over, reduced, x]);
  const moved = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  return (
    <View style={styles.titleBox} onLayout={(e) => setBox(e.nativeEvent.layout.width)}>
      {/* Wide enough for any title, so the text measures its natural width. */}
      <Animated.View style={[styles.titleRun, { marginLeft: over ? 0 : Math.max(0, (box - width) / 2) }, moved]}>
        <Text
          numberOfLines={1}
          maxFontSizeMultiplier={1}
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          style={[styles.title, { fontFamily: font, fontSize: size, lineHeight: Math.round(size * 1.2), color: d.lit }]}>
          {text}
        </Text>
      </Animated.View>
    </View>
  );
}

const useStyles = makeStyles((colors) => {
  const d = deckPalette(colors);
  return {
    panel: {
      borderRadius: 7,
      borderWidth: 1.5,
      borderColor: d.edge,
      backgroundColor: d.l2,
      ...gradientFill([`${d.l1} 0%`, `${d.l2} 26%`, `${d.l2} 58%`, `${d.l3} 59%`, `${d.l3} 88%`, `${d.l2} 100%`]),
    },
    readout: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 9 },
    clock: { flexDirection: 'row', gap: 1.5 },
    badges: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 5, overflow: 'hidden' },
    badge: { height: 13, paddingHorizontal: 4, borderRadius: 3, justifyContent: 'center', backgroundColor: d.lit },
    badgeText: { fontSize: 11, lineHeight: 13, fontWeight: '400', letterSpacing: 0.3, includeFontPadding: false },
    spectrum: { overflow: 'hidden', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: d.lit },
    titleBox: { overflow: 'hidden', marginHorizontal: 9 },
    titleRun: { width: 6000, flexDirection: 'row' },
    title: { fontWeight: '400', letterSpacing: 0.7, textTransform: 'uppercase', includeFontPadding: false },
  };
});
