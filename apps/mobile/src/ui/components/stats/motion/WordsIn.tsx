import { useMemo, type ReactElement } from 'react';
import { StyleSheet, View, type StyleProp, type TextStyle } from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';

import { Text } from '@/ui/components/Text';

import { clamp01, justifyFor, outCubic, seg, splitTextStyle, textMetrics, useTimeline } from './shared';

export type WordsInProps = {
  text: string;
  delay?: number;
  /** ms between words, default 70 */
  stagger?: number;
  style?: StyleProp<TextStyle>;
  color?: string;
};

const WORD_MS = 560;
/** A space in the system fonts is ~0.25 em. */
const SPACE_EM = 0.26;

/**
 * Text revealed word by word: each word rises and fades in, staggered. Words are separate pieces in a wrapping row, so
 * lines break like normal text; the style's textAlign becomes the row's justification and its margins / size go on
 * the row. The words stay real text, read in order.
 */
export function WordsIn({ text, delay = 0, stagger = 70, style, color }: WordsInProps): ReactElement {
  const words = useMemo(() => text.split(/\s+/).filter(Boolean), [text]);
  const { fontSize, lineHeight, align } = textMetrics(style);
  const { box, text: textStyle } = splitTextStyle(style);
  const t = useTimeline(Math.max(0, words.length - 1) * stagger + WORD_MS, delay);
  const rise = Math.max(8, fontSize * 0.45);
  const letterSpacing = typeof textStyle.letterSpacing === 'number' ? textStyle.letterSpacing : 0;
  return (
    <View
      style={[styles.row, { justifyContent: justifyFor(align), columnGap: Math.max(2, fontSize * SPACE_EM + letterSpacing) }, box]}>
      {words.map((w, i) => (
        <Word key={`${i}-${w}`} t={t} start={i * stagger} rise={rise}>
          <Text style={[textStyle, { lineHeight }]} color={color}>
            {w}
          </Text>
        </Word>
      ))}
    </View>
  );
}

function Word({ t, start, rise, children }: { t: SharedValue<number>; start: number; rise: number; children: ReactElement }) {
  const anim = useAnimatedStyle(() => {
    const x = seg(t.value, start, WORD_MS);
    return { opacity: clamp01(x * 1.6), transform: [{ translateY: rise * (1 - outCubic(x)) }] };
  });
  return (
    <Animated.View style={anim}>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end' },
});
