import { useEffect, type ReactElement, type ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

export type BreatheProps = {
  children: ReactNode;
  /** Peak extra scale, default 0.03 */
  amount?: number;
  /** ms for one in-and-out, default 4000 */
  period?: number;
  style?: StyleProp<ViewStyle>;
};

/** Slow breathing scale for heroes: 1 → 1 + amount → 1, forever, on the UI thread. */
export function Breathe({ children, amount = 0.03, period = 4000, style }: BreatheProps): ReactElement {
  const v = useSharedValue(0);
  useEffect(() => {
    v.set(0);
    v.set(withRepeat(withTiming(1, { duration: Math.max(1, period / 2), easing: Easing.inOut(Easing.sin) }), -1, true));
    return () => cancelAnimation(v);
  }, [v, period]);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: 1 + amount * v.value }] }));
  return <Animated.View style={[style, anim]}>{children}</Animated.View>;
}
