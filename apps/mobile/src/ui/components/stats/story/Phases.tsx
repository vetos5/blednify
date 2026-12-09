import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

const OUT_MS = 340;

/**
 * Two acts on one card: `first` shows, then at `at` ms it lifts away out of a fade and `then` takes its place (its
 * own entrance animations start when it mounts). Both are laid out over the same area.
 */
export function Phases({ at, first, then }: { at: number; first: ReactNode; then: ReactNode }) {
  const [second, setSecond] = useState(false);
  const out = useSharedValue(0);
  useEffect(() => {
    out.set(withDelay(at, withTiming(1, { duration: OUT_MS, easing: Easing.in(Easing.quad) })));
    const timer = setTimeout(() => setSecond(true), at + OUT_MS - 60);
    return () => {
      clearTimeout(timer);
      cancelAnimation(out);
    };
  }, [at, out]);
  const style = useAnimatedStyle(() => ({
    opacity: 1 - out.value,
    transform: [{ translateY: -36 * out.value }, { scale: 1 - 0.04 * out.value }],
  }));
  return second ? (
    <Animated.View key="then" style={styles.layer}>
      {then}
    </Animated.View>
  ) : (
    <Animated.View key="first" style={[styles.layer, style]}>
      {first}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  layer: { ...StyleSheet.absoluteFill },
});
