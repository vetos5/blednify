import type { ReactElement, ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import { CAN_BLUR, clamp01, outCubic, useTimeline } from './shared';

export type BlurInProps = {
  children: ReactNode;
  delay?: number;
  /** ms, default 750 */
  duration?: number;
  /** Where it rises from; default 'below'. */
  from?: 'below' | 'above' | 'none';
  style?: StyleProp<ViewStyle>;
};

const RISE = 16;
const BLUR = 12;
const SCALE = 0.06;

/**
 * Children come into focus: fade up out of a blur, rising (or dropping) a little and settling from 1.06 scale.
 * The blur is a `filter` animated on the UI thread: CSS on web, RenderEffect on Android 12+. Elsewhere it's left out
 * entirely and the fade, rise and scale carry it. The filter is removed once settled so nothing keeps a layer.
 */
export function BlurIn({ children, delay = 0, duration = 750, from = 'below', style }: BlurInProps): ReactElement {
  const t = useTimeline(duration, delay);
  const dy = from === 'below' ? RISE : from === 'above' ? -RISE : 0;
  const anim = useAnimatedStyle(() => {
    const x = clamp01(t.value / duration);
    const e = outCubic(x);
    const base = {
      opacity: outCubic(clamp01(x * 1.5)),
      transform: [{ translateY: dy * (1 - e) }, { scale: 1 + SCALE * (1 - e) }],
    };
    return CAN_BLUR ? { ...base, filter: x >= 1 ? [] : [{ blur: BLUR * (1 - e) }] } : base;
  });
  return <Animated.View style={[style, anim]}>{children}</Animated.View>;
}
