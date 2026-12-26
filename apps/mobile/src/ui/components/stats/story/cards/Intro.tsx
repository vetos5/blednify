import { FX_PALETTES, ThermalRibbons } from '@/ui/components/stats/fx';
import { BlurIn, WordsIn } from '@/ui/components/stats/motion';
import { Text } from '@/ui/components/Text';
import { monthName } from '@/ui/stats-range';

import { ACCENT, Body, contentWidth, fitFont, kit, soft, type CardProps } from '../kit';
import { language, locale, t } from '@/i18n';

/** "Your 2026", "Your December", or the range's own name. */
export function introCopy(title: string): { kicker: string; giant: string; span: 'year' | 'month' | 'other' } {
  // "Ваш грудень": a month's name is lower case inside a phrase, outside English.
  const giant = t('Your {title}', { title: language() === 'en' ? title : title.toLocaleLowerCase(locale()) });
  if (/^\d{4}$/.test(title)) return { kicker: t('YOUR YEAR IN MUSIC'), giant, span: 'year' };
  if (Array.from({ length: 12 }, (_, m) => monthName(m)).some((m) => title.startsWith(m))) return { kicker: t('YOUR MONTH IN MUSIC'), giant, span: 'month' };
  return { kicker: t('YOUR MUSIC'), giant: title, span: 'other' };
}

export function IntroCard({ summary: s, title, box, insets }: CardProps) {
  const empty = s.plays === 0 && s.ms < 60_000;
  const copy = introCopy(title);
  const c = ACCENT.intro;
  const size = fitFont(copy.giant, contentWidth(box.width), 92, 44);
  return (
    <>
      <ThermalRibbons variant="edges" palette={FX_PALETTES.thermal} seed={11} />
      <Body insets={insets}>
        <BlurIn delay={250}>
          <Text style={kit.kicker} color={c}>
            {empty ? t('NOT MUCH YET') : copy.kicker}
          </Text>
        </BlurIn>
        <WordsIn
          text={copy.giant}
          delay={550}
          stagger={170}
          color={c}
          style={[kit.centerText, { fontSize: size, lineHeight: Math.round(size * 0.98), fontWeight: '900', letterSpacing: -size * 0.045, marginTop: 14 }]}
        />
        <BlurIn delay={1500} style={{ marginTop: 22 }}>
          <Text style={kit.lead} color={soft(c, 0.8)}>
            {empty ? t('Play some songs and come back: your story fills in as you listen.') : t('Let’s look at what kept you company.')}
          </Text>
        </BlurIn>
      </Body>
    </>
  );
}
