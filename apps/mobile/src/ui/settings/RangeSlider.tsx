import { useState } from 'react';
import { Platform, View } from 'react-native';
import { GestureDetector, useCompetingGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler';
import { useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { haptics } from '@/ui/haptics';
import { makeStyles, useColors } from '@/ui/theme';
import { useTvAdjust } from '@/ui/tv/tv';

const THUMB = 16;
const TRACK = 4;
const SLOP: [number, number] = [-4, 4];
const AWAY: [number, number] = [-20, 20];

type Props = {
  value: number;
  min: number;
  max: number;
  step: number;
  /** The value the finger left, or a keyboard or screen reader step. */
  onCommit(value: number): void;
  /** The value under the finger while it drags. */
  onDrag?(value: number | null): void;
  label: string;
  format(value: number): string;
  /** A fader: bottom is `min`. It takes the height of `length`. */
  vertical?: boolean;
  length?: number;
  /** Where the filled part starts (0 for a gain, which goes both ways); `min` otherwise. */
  from?: number;
};

/**
 * A stepped slider for the sound settings, horizontal or a fader, by touch, mouse, keyboard and screen reader. The
 * value is handed over on release: each change rebuilds the filters.
 */
export function RangeSlider({ value, min, max, step, onCommit, onDrag, label, format, vertical = false, length = 140, from = min }: Props) {
  const styles = useStyles();
  const colors = useColors();
  const [drag, setDrag] = useState<number | null>(null);
  const size = useSharedValue(0);
  const last = useSharedValue(value);
  const shown = drag ?? value;

  const move = (v: number) => {
    setDrag(v);
    onDrag?.(v);
    haptics.select();
  };
  const commit = (v: number | null) => {
    setDrag(null);
    onDrag?.(null);
    if (v !== null && v !== value) onCommit(v);
  };

  /** The step under a touch; the thumb's centre travels between the two ends. */
  const valueAt = (x: number, y: number) => {
    'worklet';
    const run = Math.max(1, size.get() - THUMB);
    const along = vertical ? size.get() - THUMB / 2 - y : x - THUMB / 2;
    const f = Math.min(1, Math.max(0, along / run));
    const v = min + Math.round((f * (max - min)) / step) * step;
    return Math.round(Math.min(max, v) * 1000) / 1000;
  };

  const follow = (x: number, y: number) => {
    'worklet';
    const v = valueAt(x, y);
    if (v === last.get()) return;
    last.set(v);
    scheduleOnRN(move, v);
  };

  const pan = usePanGesture({
    // A fader moves up and down and leaves sideways swipes alone, a slider the other way round (no spread here: the
    // worklets Babel plugin can't read one).
    activeOffsetX: vertical ? undefined : SLOP,
    activeOffsetY: vertical ? SLOP : undefined,
    failOffsetX: vertical ? AWAY : undefined,
    failOffsetY: vertical ? undefined : AWAY,
    onActivate: (e) => {
      'worklet';
      last.set(Number.NaN);
      follow(e.x, e.y);
    },
    onUpdate: (e) => {
      'worklet';
      follow(e.x, e.y);
    },
    onDeactivate: (e) => {
      'worklet';
      scheduleOnRN(commit, e.canceled ? null : last.get());
    },
  });
  const tap = useTapGesture({
    onDeactivate: (e) => {
      'worklet';
      if (!e.canceled) scheduleOnRN(commit, valueAt(e.x, e.y));
    },
  });
  const gesture = useCompetingGestures(pan, tap);

  const stepBy = (d: number) => commit(Math.round(Math.min(max, Math.max(min, value + d * step)) * 1000) / 1000);
  // TV: the focused slider takes left and right; a fader is taken hold of with OK, then moves with up and down.
  const { held, focusProps } = useTvAdjust(stepBy, undefined, vertical);

  const at = (v: number) => (Math.min(max, Math.max(min, v)) - min) / (max - min);
  const lo = Math.min(at(from), at(shown));
  const span = Math.abs(at(shown) - at(from));
  // The thumb and the fill keep half a thumb clear of each end.
  const pct = (f: number) => `${f * 100}%` as const;

  const web =
    Platform.OS === 'web'
      ? ({
          onKeyDown: (e: KeyboardEvent) => {
            const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0;
            if (!d) return;
            e.preventDefault();
            e.stopPropagation();
            stepBy(d);
          },
        } as object)
      : null;

  return (
    <GestureDetector gesture={gesture} touchAction={vertical ? 'pan-x' : 'pan-y'} userSelect="none">
      <View
        collapsable={false}
        focusable
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        // aria-value* rather than accessibilityValue: react-native-web drops the latter.
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={shown}
        aria-valuetext={format(shown)}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => stepBy(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
        onLayout={(e) => size.set(vertical ? e.nativeEvent.layout.height : e.nativeEvent.layout.width)}
        style={vertical ? [styles.fader, { height: length }] : styles.slider}
        {...web}
        {...focusProps}>
        <View pointerEvents="none" style={vertical ? styles.faderRun : styles.sliderRun}>
          <View style={vertical ? styles.faderTrack : styles.sliderTrack} />
          <View
            style={
              vertical
                ? [styles.faderFill, { bottom: pct(lo), height: pct(span), backgroundColor: colors.accent }]
                : [styles.sliderFill, { left: pct(lo), width: pct(span), backgroundColor: colors.accent }]
            }
          />
          <View style={vertical ? [styles.thumb, styles.faderThumb, { bottom: pct(at(shown)) }, held && { backgroundColor: colors.accent, transform: [{ scale: 1.5 }] }] : [styles.thumb, styles.sliderThumb, { left: pct(at(shown)) }]} />
        </View>
      </View>
    </GestureDetector>
  );
}

const useStyles = makeStyles((colors) => ({
  slider: { height: 32, justifyContent: 'center', ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as object) : null) },
  sliderRun: { height: THUMB, marginHorizontal: THUMB / 2, justifyContent: 'center' },
  sliderTrack: { height: TRACK, borderRadius: TRACK / 2, backgroundColor: colors.track },
  sliderFill: { position: 'absolute', top: (THUMB - TRACK) / 2, height: TRACK, borderRadius: TRACK / 2 },
  sliderThumb: { top: 0, marginLeft: -THUMB / 2 },
  fader: { alignSelf: 'stretch', alignItems: 'center', ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as object) : null) },
  faderRun: { flex: 1, width: THUMB, marginVertical: THUMB / 2, alignItems: 'center' },
  faderTrack: { position: 'absolute', top: 0, bottom: 0, width: TRACK, borderRadius: TRACK / 2, backgroundColor: colors.track },
  faderFill: { position: 'absolute', width: TRACK, borderRadius: TRACK / 2 },
  faderThumb: { left: 0, marginBottom: -THUMB / 2 },
  thumb: { position: 'absolute', width: THUMB, height: THUMB, borderRadius: THUMB / 2, backgroundColor: colors.text },
}));
