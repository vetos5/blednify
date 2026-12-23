import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { useCompetingGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler';
import { Easing, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { formatDuration, onProgress, useProgressSeconds } from '@/core';

import { haptics } from './haptics';
import { seekPlayer } from './seek';

function clamp01(v: number) {
  'worklet';
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * What a seek slider needs, whatever it looks like (components/SeekBar.tsx, the Deck's groove): the gesture, the played
 * ratio on the UI thread, and the slider's accessibility props. Scrubs locally and only seeks on release.
 * `slop`: how far above and below the track a touch still counts. `ease` glides between the 4 Hz playback ticks, which
 * draws frames all through playback; without it the thumb moves once per tick.
 */
export function useSeek({ fallbackDurationMs, slop = 18, ease = true }: { fallbackDurationMs: number; slop?: number; ease?: boolean }) {
  const { positionSec, durationMs: liveDuration } = useProgressSeconds();
  const positionMs = positionSec * 1000;
  const durationMs = liveDuration > 0 ? liveDuration : fallbackDurationMs;

  const width = useSharedValue(0);
  const ratio = useSharedValue(0);
  const scrubbing = useSharedValue(false);
  const lastSec = useSharedValue(-1);
  const duration = useSharedValue(durationMs);
  const [scrubMs, setScrubMs] = useState<number | null>(null);

  useEffect(() => {
    duration.set(durationMs);
  }, [durationMs, duration]);

  // Follow playback unless the user is scrubbing. Core holds `positionMs` at a seek target until the
  // native player arrives there, so neither the thumb nor the time label bounces back while it settles.
  useEffect(() => {
    if (scrubMs !== null) return;
    return onProgress((p) => {
      const r = durationMs > 0 ? clamp01(p.positionMs / durationMs) : 0;
      // Web worklets run on JS: update on the playback tick instead of keeping a frame loop alive.
      ratio.set(!ease || Platform.OS === 'web' || Math.abs(ratio.get() - r) > 0.02 ? r : withTiming(r, { duration: 260, easing: Easing.linear }));
    });
  }, [durationMs, scrubMs, ratio, ease]);

  const commit = (r: number) => {
    seekPlayer(Math.round(r * durationMs));
    setScrubMs(null);
    haptics.select();
  };

  const updateFromX = (x: number) => {
    'worklet';
    ratio.set(clamp01(x / Math.max(1, width.get())));
    const sec = Math.floor((ratio.get() * duration.get()) / 1000);
    if (sec !== lastSec.get()) {
      lastSec.set(sec);
      scheduleOnRN(setScrubMs, sec * 1000);
    }
  };

  const pan = usePanGesture({
    activeOffsetX: [-4, 4],
    failOffsetY: [-24, 24],
    hitSlop: { vertical: slop },
    onActivate: (e) => {
      'worklet';
      scrubbing.set(true);
      lastSec.set(-1);
      updateFromX(e.x);
    },
    onUpdate: (e) => {
      'worklet';
      updateFromX(e.x);
    },
    onDeactivate: (e) => {
      'worklet';
      scrubbing.set(false);
      if (e.canceled) scheduleOnRN(setScrubMs, null);
      else scheduleOnRN(commit, ratio.get());
    },
  });

  const tap = useTapGesture({
    hitSlop: { vertical: slop },
    onDeactivate: (e) => {
      'worklet';
      if (e.canceled) return;
      ratio.set(clamp01(e.x / Math.max(1, width.get())));
      scheduleOnRN(commit, ratio.get());
    },
  });

  const gesture = useCompetingGestures(pan, tap);

  const shownMs = scrubMs ?? positionMs;

  /** For the view the gesture is on. */
  const slider = {
    onLayout: (e: { nativeEvent: { layout: { width: number } } }) => {
      width.set(e.nativeEvent.layout.width);
    },
    accessibilityRole: 'adjustable' as const,
    accessibilityLabel: 'Seek',
    // aria-value* rather than accessibilityValue: react-native-web drops the latter, leaving a slider with no value.
    'aria-valuemin': 0,
    'aria-valuemax': Math.round(durationMs / 1000),
    'aria-valuenow': Math.round(shownMs / 1000),
    'aria-valuetext': formatDuration(shownMs),
    accessibilityActions: [{ name: 'increment' }, { name: 'decrement' }],
    onAccessibilityAction: (e: { nativeEvent: { actionName: string } }) => {
      const delta = e.nativeEvent.actionName === 'increment' ? 10_000 : -10_000;
      seekPlayer(Math.min(durationMs, Math.max(0, positionMs + delta)));
    },
  };

  return { gesture, slider, ratio, width, scrubbing, shownMs, durationMs, isScrubbing: scrubMs !== null };
}
