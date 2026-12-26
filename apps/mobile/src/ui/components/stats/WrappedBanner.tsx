import { LinearGradient } from 'expo-linear-gradient';
import { useMemo } from 'react';
import { View } from 'react-native';

import { useListeningSummary, useStatsState, type DayRange } from '@/core';

import { haptics } from '../../haptics';
import { useGutter } from '../../layout';
import { nav } from '../../nav';
import { minutesOf } from '../../stats-range';
import { makeStyles, radius, space, useColors } from '../../theme';
import { Icon } from '../Icon';
import { PressableScale } from '../PressableScale';
import { MetalCard } from '../SilverWindow';
import { Text } from '../Text';
import { t, tn } from '@/i18n';

/** Wrapped season: December shows this year's, the first half of January last year's. */
function seasonYear(now = new Date()): number | null {
  if (now.getMonth() === 11) return now.getFullYear();
  if (now.getMonth() === 0 && now.getDate() <= 15) return now.getFullYear() - 1;
  return null;
}

/** Home banner for the yearly Wrapped, in season and once there is something to show. */
export function WrappedBanner() {
  const year = seasonYear();
  const { enabled } = useStatsState();
  if (year === null || !enabled) return null;
  return <Banner year={year} />;
}

function Banner({ year }: { year: number }) {
  const styles = useStyles();
  const colors = useColors();
  const gutter = useGutter();
  const range = useMemo<DayRange>(() => ({ from: `${year}-01-01`, to: `${year}-12-31` }), [year]);
  const { summary } = useListeningSummary(range);
  if (!summary || summary.plays < 10) return null;
  const card = (
      <LinearGradient colors={[colors.accent, colors.accentDeep]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.card}>
        <View style={styles.flex}>
          <Text variant="heading" color={colors.onAccent}>
            {t('Your {year} Encore', { year })}
          </Text>
          <Text variant="caption" color={colors.onAccent}>
            {tn('{count} minute, your top songs and more', '{count} minutes, your top songs and more', minutesOf(summary.ms))}
          </Text>
        </View>
        <Icon name="play" size={22} color={colors.onAccent} />
      </LinearGradient>
  );
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={t('Play your {title} Encore', { title: year })}
      onPress={() => {
        haptics.press();
        nav.wrapped(range.from, range.to);
      }}
      style={colors.silver ? styles.wrapSilver : [styles.wrap, { marginHorizontal: gutter }]}>
      {colors.silver ? <MetalCard>{card}</MetalCard> : card}
    </PressableScale>
  );
}

const useStyles = makeStyles(() => ({
  wrap: { borderRadius: radius.lg, overflow: 'hidden', marginTop: space.lg, marginBottom: space.xl },
  wrapSilver: { marginHorizontal: space.sm, marginBottom: space.lg },
  card: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg },
  flex: { flex: 1 },
}));
