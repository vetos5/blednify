import { StyleSheet, View } from 'react-native';

import type { Summary } from '@/core';
import { FX_PALETTES, RippleRings } from '@/ui/components/stats/fx';
import { CountUp, StaggerIn, WordsIn } from '@/ui/components/stats/motion';
import { Text } from '@/ui/components/Text';
import { longDay, minutesOf, shortDay } from '@/ui/stats-range';

import { ACCENT, Body, kit, soft, type CardProps } from '../kit';
import { t, tn } from '@/i18n';

type Fact = { n: number; unit: string; line: string };

/** The highlights worth a card: a streak of 2+ days, the busiest day, songs heard for the first time. */
export function highlightsOf(s: Summary): Fact[] {
  const facts: Fact[] = [];
  if (s.longestStreak && s.longestStreak.days > 1)
    facts.push({
      n: s.longestStreak.days,
      unit: tn('days in a row', 'days in a row', s.longestStreak.days),
      line: t('of music, {from} – {to}', { from: shortDay(s.longestStreak.from), to: shortDay(s.longestStreak.to) }),
    });
  if (s.busiestDay && minutesOf(s.busiestDay.ms) > 0) {
    const m = minutesOf(s.busiestDay.ms);
    facts.push({ n: m, unit: tn('minute', 'minutes', m), line: t('on {day}, your busiest day', { day: longDay(s.busiestDay.day) }) });
  }
  if (s.discoveries > 0)
    facts.push({ n: s.discoveries, unit: tn('new song', 'new songs', s.discoveries), line: t('played for the very first time') });
  return facts;
}

const ROW_DELAY = 700;
const ROW_STAGGER = 650;

export function HighlightsCard({ summary: s, insets }: CardProps) {
  const c = ACCENT.highlights;
  const facts = highlightsOf(s);
  return (
    <>
      <RippleRings palette={FX_PALETTES.ember} origin={{ x: 1.05, y: -0.05 }} seed={13} />
      <Body insets={insets} align="stretch">
        <WordsIn text={t('A few more things')} delay={200} stagger={110} color={c} style={kit.headline} />
        <StaggerIn delay={ROW_DELAY} stagger={ROW_STAGGER} from="below" style={styles.list}>
          {facts.map((f, i) => (
            <View key={f.unit} style={[styles.fact, i > 0 && styles.rule]}>
              <View style={styles.numberRow}>
                <CountUp
                  to={f.n}
                  delay={ROW_DELAY + i * ROW_STAGGER + 120}
                  duration={1500}
                  color={c}
                  style={styles.big}
                />
                <Text style={styles.unit} color={c} numberOfLines={1}>
                  {f.unit}
                </Text>
              </View>
              <Text style={styles.line} color={soft(c, 0.78)}>
                {f.line}
              </Text>
            </View>
          ))}
        </StaggerIn>
      </Body>
    </>
  );
}

const styles = StyleSheet.create({
  list: { marginTop: 22, width: '100%' },
  fact: { paddingVertical: 16, alignItems: 'center' },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.2)' },
  numberRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: 10, flexWrap: 'wrap' },
  big: { fontSize: 64, lineHeight: 68, fontWeight: '900', letterSpacing: -2.8 },
  unit: { fontSize: 24, lineHeight: 28, fontWeight: '900', letterSpacing: -0.8 },
  line: { fontSize: 17, lineHeight: 22, fontWeight: '700', textAlign: 'center', marginTop: 2 },
});
