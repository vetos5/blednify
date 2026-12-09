import { useEffect, useState, type ReactElement } from 'react';
import { StyleSheet, View, type StyleProp, type TextStyle } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

import { Text } from '@/ui/components/Text';

import { splitTextStyle, textMetrics } from './shared';

export type TickerProps = {
  text: string;
  style?: StyleProp<TextStyle>;
  color?: string;
  /** ms per roll, default 700 */
  duration?: number;
};

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
const CELLS = [...DIGITS, ...DIGITS, ...DIGITS];
/** Odometer feel: each column a beat after the one on its right. */
const COLUMN_LAG = 45;
/** Fast out, small mechanical overshoot into place. */
const ROLL = Easing.bezier(0.2, 0.9, 0.25, 1.08);

/**
 * Odometer text. Each digit is a clipped column of 0-9 that rolls through the digits between to its new value when
 * `text` changes (the short way round, so 9 → 0 carries forward one step); any other character cross-fades. Characters are matched from the right, like an odometer, so "9:59"
 * → "10:00" rolls the minutes and adds the leading 1; characters that appear fade in, ones that go are dropped.
 * The row height is the style's lineHeight (fontSize × 1.2 if unset); tabular figures keep columns the same width.
 */
export function Ticker({ text, style, color, duration = 700 }: TickerProps): ReactElement {
  const { lineHeight } = textMetrics(style);
  const { box, text: textStyle } = splitTextStyle(style);
  const [shown, setShown] = useState<{ text: string; prev: string | null }>({ text, prev: null });
  if (shown.text !== text) setShown({ text, prev: shown.text });
  const chars = Array.from(text);
  const prevChars = shown.prev === null ? null : Array.from(shown.prev);
  const glyph: TextStyle[] = [styles.glyph, textStyle, { lineHeight, height: lineHeight }];
  return (
    <View style={[styles.row, box]}>
      {chars.map((ch, i) => {
        const fromRight = chars.length - 1 - i;
        const digit = ch >= '0' && ch <= '9';
        const before = prevChars ? prevChars[prevChars.length - 1 - fromRight] : undefined;
        // A slot that wasn't there (or held the other kind of character) on the last text animates in.
        const enter = prevChars !== null && (before === undefined || (before >= '0' && before <= '9') !== digit);
        return digit ? (
          <DigitSlot
            key={`d${fromRight}`}
            digit={ch.charCodeAt(0) - 48}
            lineHeight={lineHeight}
            glyph={glyph}
            color={color}
            duration={duration}
            lag={fromRight * COLUMN_LAG}
            enter={enter}
          />
        ) : (
          <CharSlot key={`c${fromRight}`} ch={ch} lineHeight={lineHeight} glyph={glyph} color={color} duration={duration} enter={enter} />
        );
      })}
    </View>
  );
}

type SlotProps = { lineHeight: number; glyph: TextStyle[]; color?: string; duration: number; enter: boolean };

/**
 * A digit column: 0-9 three times over (positions -10..19), so a roll can wrap: 9 → 0 goes one step up like a carry
 * instead of back down through every digit. Each change rolls the short way round (at most 5 steps, ties forward),
 * after first moving the column by a whole period to [0, 10), which looks identical.
 */
function DigitSlot({ digit, lineHeight, glyph, color, duration, lag, enter }: SlotProps & { digit: number; lag: number }) {
  // Position in digits (not px), so a lineHeight change doesn't need a roll.
  const pos = useSharedValue(enter ? 0 : digit);
  const fade = useSharedValue(enter ? 0 : 1);
  useEffect(() => {
    cancelAnimation(pos);
    const now = pos.get();
    const wrapped = now - 10 * Math.floor(now / 10);
    if (wrapped !== now) pos.set(wrapped);
    const from = Math.round(wrapped);
    let step = digit - (from % 10);
    if (step > 5) step -= 10;
    else if (step <= -5) step += 10;
    if (step === 0 && wrapped === from) return;
    pos.set(withDelay(lag, withTiming(from + step, { duration, easing: ROLL })));
    return () => cancelAnimation(pos);
  }, [pos, digit, duration, lag]);
  useEffect(() => {
    fade.set(withTiming(1, { duration: duration * 0.6 }));
    return () => cancelAnimation(fade);
  }, [fade, duration]);
  const column = useAnimatedStyle(() => ({ transform: [{ translateY: -(pos.value + 10) * lineHeight }] }));
  const clip = useAnimatedStyle(() => ({ opacity: fade.value }));
  return (
    <Animated.View style={[styles.clip, { height: lineHeight }, clip]}>
      <Animated.View style={column}>
        {CELLS.map((d, i) => (
          <Text key={i} style={glyph} color={color}>
            {d}
          </Text>
        ))}
      </Animated.View>
    </Animated.View>
  );
}

function CharSlot({ ch, lineHeight, glyph, color, duration, enter }: SlotProps & { ch: string }) {
  const [state, setState] = useState<{ cur: string; prev: string | null; n: number }>({ cur: ch, prev: null, n: enter ? 1 : 0 });
  if (state.cur !== ch) setState({ cur: ch, prev: state.cur, n: state.n + 1 });
  const p = useSharedValue(state.n === 0 ? 1 : 0);
  const changes = state.n;
  useEffect(() => {
    if (changes === 0) return;
    p.set(0);
    p.set(withTiming(1, { duration: duration * 0.7, easing: Easing.out(Easing.cubic) }));
    return () => cancelAnimation(p);
  }, [p, changes, duration]);
  const shift = lineHeight * 0.35;
  const incoming = useAnimatedStyle(() => ({ opacity: p.value, transform: [{ translateY: shift * (1 - p.value) }] }));
  const outgoing = useAnimatedStyle(() => ({ opacity: 1 - p.value, transform: [{ translateY: -shift * p.value }] }));
  // Whitespace keeps its width: a lone space in a Text can collapse on web.
  const show = (c: string) => (c === ' ' ? ' ' : c);
  return (
    <View style={[styles.clip, { height: lineHeight }]}>
      {state.prev !== null ? (
        <Animated.View style={[StyleSheet.absoluteFill, outgoing]}>
          <Text style={[glyph, styles.center]} color={color}>
            {show(state.prev)}
          </Text>
        </Animated.View>
      ) : null}
      <Animated.View style={incoming}>
        <Text style={glyph} color={color}>
          {show(state.cur)}
        </Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  clip: { overflow: 'hidden' },
  glyph: { fontVariant: ['tabular-nums'], textAlign: 'center' },
  center: { textAlign: 'center' },
});
