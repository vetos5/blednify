import { View, type StyleProp, type TextStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { useStore } from 'zustand';

import { progressStore } from '@/core/player/store';
import { groupWords, wordSpans, type LyricPart } from '@/core/lyrics-pure';
import { Text } from '@/ui/components/Text';

/** A word not sung yet, on the line being sung. */
const UNSUNG = 'rgba(255,255,255,0.42)';
const SUNG = '#fff';

export type WordLineProps = {
  part: LyricPart;
  style: StyleProp<TextStyle>;
  fontSize: number;
  align: 'left' | 'center' | 'right';
  /** This line is being sung: fill its words. */
  active: boolean;
  /** Switch a word's colour as it starts instead of filling it (Fewer effects, reduced motion). */
  calm: boolean;
  nextMs: number | undefined;
  clock: SharedValue<number>;
};

/**
 * One line, word by word. Lines with word times are always laid out as a row of words, sung or not, so a line never
 * wraps differently when its turn comes.
 */
export function WordLine(props: WordLineProps) {
  const { part, style, align } = props;
  const groups = part.words ? groupWords(part.words) : null;
  if (!groups) return <Text style={[style, { textAlign: align }]}>{part.text}</Text>;
  if (props.active && props.calm) return <SteppedWords {...props} groups={groups} />;
  return <Words {...props} groups={groups} sungUpTo={null} />;
}

type Groups = NonNullable<ReturnType<typeof groupWords>>;

/** Re-renders this line alone, once per word. */
function SteppedWords(props: WordLineProps & { groups: Groups }) {
  const { words = [] } = props.part;
  const sungUpTo = useStore(progressStore, (s) => words.filter((w) => w.timeMs <= s.positionMs).length);
  return <Words {...props} sungUpTo={sungUpTo} />;
}

function Words({ part, groups, style, fontSize, align, active, calm, nextMs, clock, sungUpTo }: WordLineProps & { groups: Groups; sungUpTo: number | null }) {
  const words = part.words!;
  const spans = wordSpans(part, nextMs);
  const justify = align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start';
  // A gap between columns never hangs at the end of a row; scripts without spaces need it word by word instead.
  const spaced = groups.slice(0, -1).every((g) => g.space);
  return (
    // Read as one sentence, not word by word.
    <View
      accessible
      accessibilityLabel={part.text}
      style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: justify, columnGap: spaced ? fontSize * 0.25 : 0 }}>
      {groups.map((group, g) => (
        <View key={g} style={{ flexDirection: 'row', marginRight: !spaced && group.space ? fontSize * 0.25 : 0 }}>
          {group.indices.map((i) => (
            <Word
              key={i}
              text={words[i].text.trim()}
              style={style}
              color={!active ? SUNG : sungUpTo !== null && i < sungUpTo ? SUNG : UNSUNG}
              fill={active && !calm ? spans[i] : null}
              clock={clock}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

function Word({
  text,
  style,
  color,
  fill,
  clock,
}: {
  text: string;
  style: StyleProp<TextStyle>;
  color: string;
  fill: { start: number; end: number } | null;
  clock: SharedValue<number>;
}) {
  return (
    <View>
      <Text style={[style, { color }]}>{text}</Text>
      {fill ? <Fill text={text} style={style} start={fill.start} end={fill.end} clock={clock} /> : null}
    </View>
  );
}

/**
 * The sung part of a word, lit from the left: a clipping box slides in while the text inside slides back by the same
 * amount, so only transforms change (no layout per frame).
 */
function Fill({
  text,
  style,
  start,
  end,
  clock,
}: {
  text: string;
  style: StyleProp<TextStyle>;
  start: number;
  end: number;
  clock: SharedValue<number>;
}) {
  // Measured here, not on every word of the page: only the line being sung needs its widths.
  const width = useSharedValue(0);
  const clip = useAnimatedStyle(() => {
    const p = Math.min(1, Math.max(0, (clock.get() - start) / (end - start)));
    return { opacity: p > 0 && width.get() > 0 ? 1 : 0, transform: [{ translateX: (p - 1) * width.get() }] };
  });
  const counter = useAnimatedStyle(() => {
    const p = Math.min(1, Math.max(0, (clock.get() - start) / (end - start)));
    return { transform: [{ translateX: (1 - p) * width.get() }] };
  });
  return (
    <Animated.View
      onLayout={(e) => width.set(e.nativeEvent.layout.width)}
      style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden' }, clip]}
      aria-hidden
      importantForAccessibility="no-hide-descendants">
      <Animated.View style={counter}>
        <Text style={[style, { color: SUNG }]}>{text}</Text>
      </Animated.View>
    </Animated.View>
  );
}
