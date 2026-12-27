import { StyleSheet, View, type StyleProp, type TextStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { useStore } from 'zustand';

import { progressStore } from '@/core/player/store';
import { groupWords, wordSpans, type LyricPart } from '@/core/lyrics-pure';
import { Text } from '@/ui/components/Text';
import { isTv } from '@/ui/tv/tv';

export type WordColors = { sung: string; unsung: string };
/** The phone's lyrics page is always dark: white, and dimmed for a word not sung yet on the line being sung. */
const ON_DARK: WordColors = { sung: '#fff', unsung: 'rgba(255,255,255,0.42)' };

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
  /** For a page that follows the theme (the desktop panel). */
  colors?: WordColors;
};

/**
 * One line, word by word. Lines with word times are always laid out as a row of words, sung or not, so a line never
 * wraps differently when its turn comes.
 */
export function WordLine(props: WordLineProps) {
  const { part, style, align } = props;
  const groups = part.words ? groupWords(part.words) : null;
  if (!groups) return <Text style={[style, props.colors && { color: props.colors.sung }, { textAlign: align }]}>{part.text}</Text>;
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

function Words({
  part,
  groups,
  style,
  fontSize,
  align,
  active,
  calm,
  nextMs,
  clock,
  colors = ON_DARK,
  sungUpTo,
}: WordLineProps & { groups: Groups; sungUpTo: number | null }) {
  const words = part.words!;
  const spans = wordSpans(part, nextMs);
  const justify = align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start';
  // A gap between columns never hangs at the end of a row; scripts without spaces need it word by word instead.
  const spaced = groups.slice(0, -1).every((g) => g.space);
  return (
    // Read as one sentence, not word by word. Not on a TV, where that would make it a stop for the remote.
    <View
      accessible={!isTv}
      accessibilityLabel={part.text}
      style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: justify, columnGap: spaced ? fontSize * 0.25 : 0 }}>
      {groups.map((group, g) => (
        <View key={g} style={{ flexDirection: 'row', marginRight: !spaced && group.space ? fontSize * 0.25 : 0 }}>
          {group.indices.map((i) => (
            <Word
              key={i}
              text={words[i].text.trim()}
              // A piece too long for one row wraps inside its own box: its rows are aligned like the line's.
              style={[style, { textAlign: align }]}
              color={!active || (sungUpTo !== null && i < sungUpTo) ? colors.sung : colors.unsung}
              sung={colors.sung}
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
  sung,
  fill,
  clock,
}: {
  text: string;
  style: StyleProp<TextStyle>;
  color: string;
  sung: string;
  fill: { start: number; end: number } | null;
  clock: SharedValue<number>;
}) {
  return (
    <View>
      <Text style={[style, { color }]}>{text}</Text>
      {fill ? <Fill text={text} style={style} color={sung} start={fill.start} end={fill.end} clock={clock} /> : null}
    </View>
  );
}

/**
 * The sung part of a word, lit from the left: a clipping box slides in while the text inside slides back by the same
 * amount, so only transforms change (no layout per frame). A word that wrapped onto several rows (a very long word,
 * or a script written without spaces) fades in instead: one box over all its rows would light them all at once.
 */
function Fill({
  text,
  style,
  color,
  start,
  end,
  clock,
}: {
  text: string;
  style: StyleProp<TextStyle>;
  color: string;
  start: number;
  end: number;
  clock: SharedValue<number>;
}) {
  // Measured here, not on every word of the page: only the line being sung needs its widths.
  const width = useSharedValue(0);
  const wrapped = useSharedValue(false);
  const lineHeight = StyleSheet.flatten(style)?.lineHeight ?? Number.POSITIVE_INFINITY;
  const clip = useAnimatedStyle(() => {
    const p = Math.min(1, Math.max(0, (clock.get() - start) / (end - start)));
    if (wrapped.get()) return { opacity: p, transform: [{ translateX: 0 }] };
    return { opacity: p > 0 && width.get() > 0 ? 1 : 0, transform: [{ translateX: (p - 1) * width.get() }] };
  });
  const counter = useAnimatedStyle(() => {
    const p = Math.min(1, Math.max(0, (clock.get() - start) / (end - start)));
    return { transform: [{ translateX: wrapped.get() ? 0 : (1 - p) * width.get() }] };
  });
  return (
    <Animated.View
      onLayout={(e) => {
        width.set(e.nativeEvent.layout.width);
        wrapped.set(e.nativeEvent.layout.height > lineHeight * 1.5);
      }}
      style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden' }, clip]}
      aria-hidden
      importantForAccessibility="no-hide-descendants">
      <Animated.View style={counter}>
        <Text style={[style, { color }]}>{text}</Text>
      </Animated.View>
    </Animated.View>
  );
}
