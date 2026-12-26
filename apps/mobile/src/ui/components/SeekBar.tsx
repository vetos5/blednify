import type { ReactNode } from 'react';
import { View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useDerivedValue, withTiming } from 'react-native-reanimated';

import { formatDuration } from '@/core';

import { useSeek } from '../seek-gesture';
import { makeStyles, space, useColors } from '../theme';
import { useTvAdjust } from '../tv/tv';
import { Text } from './Text';

const TRACK_H = 4;
const THUMB = 14;

/**
 * Seek slider. Scrubs locally on the UI thread and only seeks on release.
 * The thumb follows playback through a store subscription on the UI thread; React only re-renders the
 * time labels, once a second.
 */
export function SeekBar({
  fallbackDurationMs,
  center,
  thin,
}: {
  fallbackDurationMs: number;
  /** Shown between the two times (the player's format line). */
  center?: ReactNode;
  /** A finer line and a smaller thumb (the player's Flat style). */
  thin?: boolean;
}) {
  const styles = useStyles();
  const colors = useColors();
  const { gesture, slider, nudge, ratio, width, scrubbing, shownMs, durationMs, isScrubbing } = useSeek({ fallbackDurationMs });
  // TV: the focused bar takes left and right.
  const { focused, focusProps } = useTvAdjust(nudge);

  // On its own, not in the thumb's style: there every playback tick started the 140 ms animation again.
  const grown = useDerivedValue(() => withTiming(scrubbing.get() || focused ? 1 : 0, { duration: 140 }));
  const fillStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: ratio.get() }] }));
  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: ratio.get() * width.get() - THUMB / 2 }, { scale: 1 + grown.get() * 0.45 }],
  }));
  const trackStyle = useAnimatedStyle(() => ({
    transform: [{ scaleY: 1 + grown.get() * 0.5 }],
  }));

  const remaining = Math.max(0, durationMs - shownMs);

  return (
    <View>
      <GestureDetector gesture={gesture}>
        <View
          style={styles.hit}
          {...slider}
          {...focusProps}>
          <Animated.View style={[styles.track, thin && styles.thinTrack, trackStyle]}>
            <Animated.View style={[styles.fill, fillStyle]} />
          </Animated.View>
          <Animated.View style={[styles.thumb, thin && styles.bare, thumbStyle]}>{thin ? <View style={styles.thinThumb} /> : null}</Animated.View>
        </View>
      </GestureDetector>
      <View style={styles.times}>
        <Text variant="mono" color={isScrubbing ? colors.text : colors.textSecondary}>
          {formatDuration(shownMs)}
        </Text>
        {center ? <View style={styles.center}>{center}</View> : null}
        <Text variant="mono">-{formatDuration(remaining)}</Text>
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  hit: { height: 28, justifyContent: 'center' },
  track: { height: TRACK_H, borderRadius: TRACK_H / 2, backgroundColor: colors.track, overflow: 'hidden' },
  fill: { height: '100%', width: '100%', backgroundColor: colors.text, transformOrigin: 'left' },
  thumb: {
    position: 'absolute',
    left: 0,
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    backgroundColor: colors.text,
    shadowColor: colors.black,
    shadowOpacity: 0.4,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  times: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: space.xs },
  center: { flex: 1, minWidth: 0, alignItems: 'center', paddingHorizontal: space.sm },
  thinTrack: { height: 2.5 },
  // The thin style's thumb: the same box (so the maths holds), a smaller dot drawn inside it.
  bare: { backgroundColor: 'transparent', shadowOpacity: 0, elevation: 0, alignItems: 'center', justifyContent: 'center' },
  thinThumb: { width: 9, height: 9, borderRadius: 4.5, backgroundColor: colors.text },
}));
