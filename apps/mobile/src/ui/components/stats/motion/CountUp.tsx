import { useEffect, useRef, useState, type ReactElement } from 'react';
import { StyleSheet, type StyleProp, type TextStyle } from 'react-native';

import { Text } from '@/ui/components/Text';

import { outQuart, textMetrics } from './shared';
import { locale } from '@/i18n';

export type CountUpProps = {
  to: number;
  from?: number;
  /** ms, default 1800 */
  duration?: number;
  delay?: number;
  /** Default: toLocaleString. Integer endpoints count in whole numbers. */
  format?: (n: number) => string;
  style?: StyleProp<TextStyle>;
  color?: string;
  /** Eased fraction of the way from `from` to `to` (0..1), JS thread, ~10/s and once with 1 at the end. */
  onProgress?: (fraction: number) => void;
  onDone?: () => void;
};

const REPORT_MS = 100;

const defaultFormat = (n: number) => n.toLocaleString(locale());

/**
 * Counts from `from` to `to`: fast start, long ease-out (500 reads 53, 376, 484, 500 at half-second steps).
 *
 * One plain Text re-rendered from a requestAnimationFrame loop on both platforms: the number is the only thing that
 * changes, so a render per frame is cheap, the text stays real text (crisp, wraps and scales like any other), and the
 * value comes from the elapsed time, so a busy frame skips numbers instead of slowing the count. Tabular figures keep
 * the digits from shifting while they change.
 */
export function CountUp({ to, from = 0, duration = 1800, delay = 0, format, style, color, onProgress, onDone }: CountUpProps): ReactElement {
  const [value, setValue] = useState(from);
  const callbacks = useRef({ onProgress, onDone });
  useEffect(() => {
    callbacks.current = { onProgress, onDone };
  });

  const integral = Number.isInteger(from) && Number.isInteger(to);
  useEffect(() => {
    let frame = 0;
    let start = -1;
    let reported = -Infinity;
    const total = Math.max(1, duration);
    const tick = (now: number) => {
      if (start < 0) start = now;
      const x = Math.min(1, (now - start) / total);
      const eased = outQuart(x);
      const n = from + (to - from) * eased;
      setValue(integral ? Math.round(n) : n);
      if (x >= 1) {
        callbacks.current.onProgress?.(1);
        callbacks.current.onDone?.();
        return;
      }
      if (now - reported >= REPORT_MS) {
        reported = now;
        callbacks.current.onProgress?.(eased);
      }
      frame = requestAnimationFrame(tick);
    };
    const timer = setTimeout(() => {
      frame = requestAnimationFrame(tick);
    }, Math.max(0, delay));
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [from, to, duration, delay, integral]);

  const { lineHeight } = textMetrics(style);
  return (
    <Text style={[styles.tabular, { lineHeight }, style]} color={color}>
      {(format ?? defaultFormat)(value)}
    </Text>
  );
}

const styles = StyleSheet.create({
  tabular: { fontVariant: ['tabular-nums'] },
});
