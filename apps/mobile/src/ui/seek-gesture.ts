import { useEffect, useRef, useState } from 'react';
import { useCompetingGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler';
import { useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { formatDuration, onProgress, useProgressSeconds } from '@/core';

import { haptics } from './haptics';
import { seekPlayer } from './seek';
import { seekTarget } from './tv/tv-pure';

/** A remote's presses this close together are one seek. */
const NUDGE_REST_MS = 600;

function clamp01(v: number) {
  'worklet';
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * What a seek slider needs, whatever it looks like (components/SeekBar.tsx, the Deck's groove): the gesture, the played
 * ratio on the UI thread, and the slider's accessibility props. Scrubs locally and only seeks on release.
 * `slop`: how far above and below the track a touch still counts. The thumb moves once per 4 Hz
 * playback tick: gliding between ticks drew frames all through playback.
 */
export function useSeek({ fallbackDurationMs, slop = 18 }: { fallbackDurationMs: number; slop?: number }) {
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
      ratio.set(durationMs > 0 ? clamp01(p.positionMs / durationMs) : 0);
    });
  }, [durationMs, scrubMs, ratio]);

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

  /** Where the remote's presses have moved the bar, not sought yet: they add up until the key rests. */
  const nudged = useRef<number | null>(null);
  const resting = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(resting.current), []);
  const nudge = (direction: -1 | 1, repeat: number) => {
    const to = seekTarget(nudged.current ?? positionMs, direction, repeat, durationMs);
    nudged.current = to;
    setScrubMs(to);
    ratio.set(durationMs > 0 ? clamp01(to / durationMs) : 0);
    clearTimeout(resting.current);
    resting.current = setTimeout(() => {
      nudged.current = null;
      commit(durationMs > 0 ? to / durationMs : 0);
    }, NUDGE_REST_MS);
  };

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

  return { gesture, slider, nudge, ratio, width, scrubbing, shownMs, durationMs, isScrubbing: scrubMs !== null };
}
