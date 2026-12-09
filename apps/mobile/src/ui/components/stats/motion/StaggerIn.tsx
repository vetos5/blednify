import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';

import { clamp01, outCubic, seg, useTimeline } from './shared';

export type StaggerInProps = {
  children: ReactNode;
  delay?: number;
  /** ms between children, default 110 */
  stagger?: number;
  /** Default 'below'. */
  from?: 'left' | 'right' | 'below';
  style?: StyleProp<ViewStyle>;
};

const ITEM_MS = 560;
const SLIDE_X = 36;
const SLIDE_Y = 22;

/**
 * Each child slides and fades in, one after another (ranked lists arriving row by row). Every child gets a plain
 * wrapper view, so lay the children out with `style` (gap, direction) rather than relying on flex from the parent.
 */
export function StaggerIn({ children, delay = 0, stagger = 110, from = 'below', style }: StaggerInProps): ReactElement {
  const items = Children.toArray(children);
  const t = useTimeline(Math.max(0, items.length - 1) * stagger + ITEM_MS, delay);
  const dx = from === 'left' ? -SLIDE_X : from === 'right' ? SLIDE_X : 0;
  const dy = from === 'below' ? SLIDE_Y : 0;
  return (
    <View style={style}>
      {items.map((child, i) => (
        <Item key={(isValidElement(child) && child.key) || i} t={t} start={i * stagger} dx={dx} dy={dy}>
          {child}
        </Item>
      ))}
    </View>
  );
}

function Item({ t, start, dx, dy, children }: { t: SharedValue<number>; start: number; dx: number; dy: number; children: ReactNode }) {
  const anim = useAnimatedStyle(() => {
    const x = seg(t.value, start, ITEM_MS);
    const k = 1 - outCubic(x);
    return { opacity: clamp01(x * 1.4), transform: [{ translateX: dx * k }, { translateY: dy * k }] };
  });
  return <Animated.View style={anim}>{children}</Animated.View>;
}
