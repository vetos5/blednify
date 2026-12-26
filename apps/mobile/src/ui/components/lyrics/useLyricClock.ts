import { useEffect } from 'react';
import { cancelAnimation, Easing, ReduceMotion, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';

import { playerStore, progressStore } from '@/core/player/store';
import { soundStore } from '@/core/sound';

/** How far ahead of the last position the clock runs; the next position (every 250 ms) redirects it. */
const HORIZON_MS = 1000;
/** A larger difference is a seek: jump there instead of catching up. */
const SEEK_MS = 300;

/**
 * The song position as a shared value that moves on every frame, so words fill smoothly without React rendering.
 * It follows the playback speed and stands still while paused or buffering.
 */
export function useLyricClock(enabled: boolean): SharedValue<number> {
  const clock = useSharedValue(progressStore.getState().positionMs);

  useEffect(() => {
    if (!enabled) return;
    const sync = () => {
      const position = progressStore.getState().positionMs;
      const { isPlaying, isBuffering } = playerStore.getState();
      if (!isPlaying || isBuffering) {
        cancelAnimation(clock);
        clock.set(position);
        return;
      }
      if (Math.abs(clock.get() - position) > SEEK_MS) clock.set(position);
      clock.set(
        withTiming(position + soundStore.getState().speed * HORIZON_MS, {
          duration: HORIZON_MS,
          easing: Easing.linear,
          // This is time, not decoration: reduced motion turns the fill off where the words are drawn.
          reduceMotion: ReduceMotion.Never,
        }),
      );
    };
    sync();
    const stopProgress = progressStore.subscribe(sync);
    const stopPlayer = playerStore.subscribe((s, prev) => {
      if (s.isPlaying !== prev.isPlaying || s.isBuffering !== prev.isBuffering) sync();
    });
    return () => {
      stopProgress();
      stopPlayer();
      cancelAnimation(clock);
    };
  }, [enabled, clock]);

  return clock;
}
