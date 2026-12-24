import { usePanGesture } from 'react-native-gesture-handler';
import { useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { player } from '@/core';

import { nav } from './nav';
import { skipTick } from './swipe-haptics';

const SWIPE_THRESHOLD = 72;
const OPEN_THRESHOLD = 36;

function skip(dir: 1 | -1) {
  skipTick();
  if (dir > 0) player.next();
  else player.previous();
}

/** The mini player's drag, whatever it looks like: up opens Now Playing, sideways skips. `x` and `y` follow the finger. */
export function useMiniPan() {
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  /** Axis the drag locked to on activation: 0 horizontal (skip), 1 vertical (open player). */
  const axis = useSharedValue(0);

  const pan = usePanGesture({
    activeOffsetX: [-14, 14],
    activeOffsetY: -14,
    onActivate: (e) => {
      'worklet';
      axis.set(Math.abs(e.translationY) > Math.abs(e.translationX) ? 1 : 0);
    },
    onUpdate: (e) => {
      'worklet';
      if (axis.get() === 1) y.set(Math.min(0, e.translationY));
      else x.set(e.translationX);
    },
    onDeactivate: (e) => {
      'worklet';
      if (axis.get() === 1) {
        if (e.translationY < -OPEN_THRESHOLD || e.velocityY < -600) scheduleOnRN(nav.player);
      } else {
        const fling = Math.abs(e.velocityX) > 700;
        if (Math.abs(e.translationX) > SWIPE_THRESHOLD || fling) {
          scheduleOnRN(skip, e.translationX < 0 ? 1 : -1);
        }
      }
      x.set(withSpring(0, { damping: 20, stiffness: 240 }));
      y.set(withSpring(0, { damping: 20, stiffness: 240 }));
    },
  });

  return { pan, x, y };
}
