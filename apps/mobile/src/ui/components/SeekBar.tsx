import { View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, withTiming } from 'react-native-reanimated';

import { formatDuration } from '@/core';

import { useSeek } from '../seek-gesture';
import { makeStyles, space, useColors } from '../theme';
import { Text } from './Text';

const TRACK_H = 4;
const THUMB = 14;

/**
 * Seek slider. Scrubs locally on the UI thread and only seeks on release.
 * The thumb follows playback through a store subscription on the UI thread; React only re-renders the
 * time labels, once a second.
 */
export function SeekBar({ fallbackDurationMs }: { fallbackDurationMs: number }) {
  const styles = useStyles();
  const colors = useColors();
  const { gesture, slider, ratio, width, scrubbing, shownMs, durationMs, isScrubbing } = useSeek({ fallbackDurationMs });

  const fillStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: ratio.get() }] }));
  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: ratio.get() * width.get() - THUMB / 2 }, { scale: withTiming(scrubbing.get() ? 1.45 : 1, { duration: 140 }) }],
  }));
  const trackStyle = useAnimatedStyle(() => ({
    transform: [{ scaleY: withTiming(scrubbing.get() ? 1.5 : 1, { duration: 140 }) }],
  }));

  const remaining = Math.max(0, durationMs - shownMs);

  return (
    <View>
      <GestureDetector gesture={gesture}>
        <View
          style={styles.hit}
          {...slider}>
          <Animated.View style={[styles.track, trackStyle]}>
            <Animated.View style={[styles.fill, fillStyle]} />
          </Animated.View>
          <Animated.View style={[styles.thumb, thumbStyle]} />
        </View>
      </GestureDetector>
      <View style={styles.times}>
        <Text variant="mono" color={isScrubbing ? colors.text : colors.textSecondary}>
          {formatDuration(shownMs)}
        </Text>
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
  times: { flexDirection: 'row', justifyContent: 'space-between', marginTop: space.xs },
}));
