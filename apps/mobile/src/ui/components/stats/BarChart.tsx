import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { makeStyles, space, useColors } from '../../theme';
import { Text } from '../Text';

export type Bar = { value: number; label: string; valueLabel: string };

/**
 * One-series bar chart: accent bars anchored to the baseline (4px rounded tops, 2px gaps), axis labels under chosen
 * bars only. Tapping (or hovering on web) a bar shows its value in the caption line above; otherwise the caption
 * shows `summary`. Bars without data keep a hairline stub so the time axis stays readable.
 */
export function BarChart({
  bars,
  height = 96,
  ticks,
  summary,
  highlight,
}: {
  bars: readonly Bar[];
  height?: number;
  /** Indexes that get an axis label under them. */
  ticks: readonly number[];
  summary: string;
  /** Index drawn in full accent (the peak); the rest are a softer accent. */
  highlight?: number;
}) {
  const styles = useStyles();
  const colors = useColors();
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(1, ...bars.map((b) => b.value));
  const shown = active !== null ? bars[active] : null;
  const gap = bars.length > 40 ? 1 : 2;
  return (
    <View>
      <Text variant="caption" numberOfLines={1} style={styles.caption}>
        {shown ? `${shown.label} · ${shown.valueLabel}` : summary}
      </Text>
      <View style={[styles.plot, { height }]} accessibilityLabel={summary}>
        {bars.map((b, i) => {
          const h = b.value > 0 ? Math.max(3, (b.value / max) * height) : 1;
          const on = active === i || (active === null && highlight === i);
          return (
            <Pressable
              key={i}
              accessibilityLabel={`${b.label}: ${b.valueLabel}`}
              onPressIn={() => setActive(i)}
              onPressOut={() => setActive(null)}
              onHoverIn={() => setActive(i)}
              onHoverOut={() => setActive((a) => (a === i ? null : a))}
              style={[styles.hit, { marginHorizontal: gap / 2 }]}>
              <View
                style={[
                  styles.bar,
                  { height: h, backgroundColor: b.value > 0 ? (on ? colors.accent : colors.accentSoft) : colors.border },
                  bars.length > 40 && styles.thin,
                ]}
              />
            </Pressable>
          );
        })}
      </View>
      <View style={styles.axis}>
        {bars.map((b, i) => (
          <View key={i} style={[styles.tickCell, { marginHorizontal: gap / 2 }]}>
            {ticks.includes(i) ? (
              <Text variant="micro" numberOfLines={1} style={styles.tick}>
                {b.label}
              </Text>
            ) : null}
          </View>
        ))}
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  caption: { marginBottom: space.sm, fontVariant: ['tabular-nums'] },
  plot: { flexDirection: 'row', alignItems: 'flex-end', borderBottomWidth: 1, borderBottomColor: colors.border },
  hit: { flex: 1, height: '100%', justifyContent: 'flex-end' },
  bar: { width: '100%', borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  thin: { borderTopLeftRadius: 1, borderTopRightRadius: 1 },
  axis: { flexDirection: 'row', marginTop: space.xs, height: 14 },
  tickCell: { flex: 1, alignItems: 'center', overflow: 'visible' },
  tick: { position: 'absolute', width: 60, textAlign: 'center', color: colors.textTertiary },
}));
