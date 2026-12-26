import { useState } from 'react';
import { View } from 'react-native';

import { FX_PALETTES, RippleRings } from '@/ui/components/stats/fx';
import { BlurIn, CountUp, WordsIn } from '@/ui/components/stats/motion';
import { Text } from '@/ui/components/Text';
import { plural } from '@/ui/format';
import { listenTime, minutesOf } from '@/ui/stats-range';

import { ACCENT, Body, contentWidth, fitFont, kit, soft, type CardProps } from '../kit';
import { Phases } from '../Phases';
import { introCopy } from './Intro';
import { locale, t, msg, tn } from '@/i18n';

/** What the caption above the counter says as it climbs: the last one lands with the final number. */
const CAPTIONS = [msg('Nice'), msg('Good job'), msg('Wow')];

export function MinutesCard({ summary: s, title, box, insets }: CardProps) {
  const minutes = minutesOf(s.ms);
  const { span } = introCopy(title);
  const headline = span === 'year' ? t('You listened a lot this year') : span === 'month' ? t('You listened a lot this month') : t('You listened a lot');
  return (
    <>
      <RippleRings palette={FX_PALETTES.lime} origin={{ x: 0.5, y: 1.08 }} seed={4} />
      <Phases
        at={2100}
        first={
          <Body insets={insets}>
            <WordsIn text={headline} delay={250} stagger={110} color={ACCENT.minutes} style={kit.headline} />
            <BlurIn delay={1000} style={{ marginTop: 14 }}>
              <Text style={kit.lead} color={soft(ACCENT.minutes, 0.8)}>
                {t('We kept a tally.')}
              </Text>
            </BlurIn>
          </Body>
        }
        then={<Counter minutes={minutes} plays={s.plays} days={s.activeDays} ms={s.ms} width={contentWidth(box.width)} insets={insets} />}
      />
    </>
  );
}

function Counter({
  minutes,
  plays,
  days,
  ms,
  width,
  insets,
}: {
  minutes: number;
  plays: number;
  days: number;
  ms: number;
  width: number;
  insets: CardProps['insets'];
}) {
  const [step, setStep] = useState(0);
  const c = ACCENT.minutesNum;
  const size = fitFont(minutes.toLocaleString(locale()), width, 116, 56, 0.62);
  return (
    <Body insets={insets}>
      <View style={{ height: 30 }}>
        <BlurIn key={step} duration={420}>
          <Text style={[kit.unit, { fontSize: 24, lineHeight: 30 }]} color={c}>
            {t(CAPTIONS[step])}
          </Text>
        </BlurIn>
      </View>
      <CountUp
        to={minutes}
        duration={2600}
        delay={150}
        color={c}
        style={[kit.centerText, { fontSize: size, lineHeight: Math.round(size * 1.05), fontWeight: '900', letterSpacing: -size * 0.04, fontVariant: ['tabular-nums'] }]}
        onProgress={(f) => setStep((now) => Math.max(now, f >= 0.999 ? 2 : f >= 0.55 ? 1 : 0))}
        onDone={() => setStep(2)}
      />
      <Text style={kit.unit} color={c}>
        {tn('minute listened', 'minutes listened', minutes)}
      </Text>
      <BlurIn delay={2300} style={{ marginTop: 26 }}>
        <Text style={kit.lead} color={soft(c, 0.82)}>
          {`${t('{plays} over {days}.', { plays: plural(plays, 'play'), days: plural(days, 'day') })}${ms >= 3_600_000 ? `\n${t('That’s {time} of music.', { time: listenTime(ms) })}` : ''}`}
        </Text>
      </BlurIn>
    </Body>
  );
}
