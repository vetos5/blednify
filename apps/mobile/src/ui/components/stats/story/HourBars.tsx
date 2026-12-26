import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming, type SharedValue } from 'react-native-reanimated';

import { Text } from '@/ui/components/Text';
import { hourLabel } from '@/ui/stats-range';

const AXIS = [0, 6, 12, 18];

/** The 24 hours of the day as bars that grow in from the left, the peak hour in `color`. */
export function HourBars({
  hours,
  peak,
  color,
  dim,
  height = 120,
  delay = 0,
}: {
  hours: readonly number[];
  peak: number;
  color: string;
  dim: string;
  height?: number;
  delay?: number;
}) {
  const grow = useSharedValue(0);
  useEffect(() => {
    grow.set(withDelay(delay, withTiming(1, { duration: 1500, easing: Easing.linear })));
    return () => cancelAnimation(grow);
  }, [delay, grow]);
  const max = Math.max(1, ...hours);
  return (
    <View style={styles.wrap}>
      <View style={[styles.bars, { height }]}>
        {hours.map((ms, h) => (
          <Bar
            key={h}
            i={h}
            grow={grow}
            target={ms > 0 ? Math.max(5, (ms / max) * height) : 3}
            color={h === peak ? color : dim}
          />
        ))}
      </View>
      <View style={styles.axis}>
        {AXIS.map(hourLabel).map((l) => (
          <Text key={l} style={styles.axisLabel} color={dim}>
            {l}
          </Text>
        ))}
      </View>
    </View>
  );
}

function Bar({ i, grow, target, color }: { i: number; grow: SharedValue<number>; target: number; color: string }) {
  const style = useAnimatedStyle(() => {
    // Each bar starts a little after its left neighbour and grows with an ease-out.
    const start = (i / 23) * 0.5;
    const x = Math.min(1, Math.max(0, (grow.value - start) / 0.5));
    const eased = 1 - (1 - x) * (1 - x) * (1 - x);
    return { height: 2 + (target - 2) * eased };
  });
  return (
    <View style={styles.col}>
      <Animated.View style={[styles.bar, { backgroundColor: color }, style]} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: '100%' },
  bars: { flexDirection: 'row', alignItems: 'flex-end' },
  col: { flex: 1, paddingHorizontal: 1.5, justifyContent: 'flex-end' },
  bar: { borderTopLeftRadius: 4, borderTopRightRadius: 4, borderBottomLeftRadius: 1, borderBottomRightRadius: 1 },
  axis: { flexDirection: 'row', marginTop: 6 },
  axisLabel: { flex: 1, fontSize: 12, lineHeight: 16, fontWeight: '800' },
});
