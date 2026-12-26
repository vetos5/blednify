import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { dayOf, type DayRange } from '@/core';

import { haptics } from '../../haptics';
import { closeSheet, showSheet } from '../../overlay';
import { longDay, monthName, WEEKDAYS } from '../../stats-range';
import { makeStyles, radius, space, useColors } from '../../theme';
import { SheetHeader } from '../ActionSheet';
import { IconButton } from '../IconButton';
import { PrimaryButton } from '../PrimaryButton';
import { Text } from '../Text';
import { t } from '@/i18n';

/** Calendar sheet: tap the first day, then the last. Future days can't be picked. */
export function pickRange(initial: DayRange | null, onPick: (r: DayRange) => void) {
  showSheet(<RangePicker initial={initial} onPick={onPick} />);
}

function RangePicker({ initial, onPick }: { initial: DayRange | null; onPick: (r: DayRange) => void }) {
  const styles = useStyles();
  const colors = useColors();
  const today = dayOf(new Date());
  const start = initial?.to ?? today;
  const [month, setMonth] = useState(() => ({ y: Number(start.slice(0, 4)), m: Number(start.slice(5, 7)) - 1 }));
  const [from, setFrom] = useState<string | null>(initial?.from ?? null);
  const [to, setTo] = useState<string | null>(initial?.to ?? null);

  const first = new Date(month.y, month.m, 1);
  const lead = (first.getDay() + 6) % 7;
  const count = new Date(month.y, month.m + 1, 0).getDate();
  const cells: (string | null)[] = [...Array<null>(lead).fill(null)];
  for (let d = 1; d <= count; d++) cells.push(dayOf(new Date(month.y, month.m, d)));
  while (cells.length % 7) cells.push(null);
  const atNow = month.y === new Date().getFullYear() && month.m === new Date().getMonth();

  const tap = (day: string) => {
    haptics.select();
    if (!from || to) {
      setFrom(day);
      setTo(null);
    } else if (day < from) {
      setTo(from);
      setFrom(day);
    } else setTo(day);
  };
  const shift = (n: number) => setMonth(({ y, m }) => ({ y: y + Math.floor((m + n) / 12), m: (((m + n) % 12) + 12) % 12 }));
  const end = to ?? from;

  return (
    <View style={styles.root}>
      <SheetHeader
        title={t('Pick dates')}
        subtitle={from ? (end && end !== from ? `${longDay(from)} – ${longDay(end)}` : t('{day} · tap the last day', { day: longDay(from) })) : t('Tap the first day')}
      />
      <View style={styles.monthRow}>
        <IconButton icon="chevron-back" label={t('Previous month')} onPress={() => shift(-1)} />
        <Text variant="subheading" style={styles.monthTitle}>
          {monthName(month.m)} {month.y}
        </Text>
        <IconButton icon="chevron-forward" label={t('Next month')} onPress={() => shift(1)} disabled={atNow} />
      </View>
      <View style={styles.grid}>
        {WEEKDAYS.map((d) => t(d)[0]).map((d, i) => (
          <View key={`h${i}`} style={styles.cell}>
            <Text variant="micro">{d}</Text>
          </View>
        ))}
        {cells.map((day, i) => {
          if (!day) return <View key={`e${i}`} style={styles.cell} />;
          const future = day > today;
          const edge = day === from || day === end;
          const inside = !!from && !!end && day > from && day < end;
          return (
            <Pressable
              key={day}
              disabled={future}
              accessibilityRole="button"
              accessibilityLabel={longDay(day)}
              accessibilityState={{ selected: edge || inside, disabled: future }}
              onPress={() => tap(day)}
              style={[styles.cell, inside && styles.inside]}>
              <View style={[styles.dayDot, edge && styles.edge]}>
                <Text
                  variant="body"
                  color={edge ? colors.onAccent : future ? colors.textTertiary : day === today ? colors.accentText : colors.text}>
                  {Number(day.slice(8))}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>
      <PrimaryButton
        label={t('Show stats')}
        icon="checkmark"
        disabled={!from}
        onPress={() => {
          if (!from) return;
          closeSheet();
          onPick({ from, to: end ?? from });
        }}
      />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { paddingHorizontal: space.lg, paddingBottom: space.lg, gap: space.sm },
  monthRow: { flexDirection: 'row', alignItems: 'center' },
  monthTitle: { flex: 1, textAlign: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: space.sm },
  cell: { width: `${100 / 7}%`, height: 42, alignItems: 'center', justifyContent: 'center' },
  inside: { backgroundColor: colors.accentSoft },
  dayDot: { width: 38, height: 38, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  edge: { backgroundColor: colors.accent },
}));
