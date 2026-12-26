import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { personaOf } from '@/core';
import { FX_PALETTES, GlowField } from '@/ui/components/stats/fx';
import { BlurIn, Ticker } from '@/ui/components/stats/motion';
import { Text } from '@/ui/components/Text';

import { HourBars } from '../HourBars';
import { ACCENT, Body, contentWidth, fitLine, kit, soft, type CardProps } from '../kit';
import { t } from '@/i18n';

/** "10:00 PM": a clock face for the rolling peak hour. */
export function clockLabel(h: number): string {
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:00 ${h < 12 ? 'AM' : 'PM'}`;
}

const ROLL_FROM = 500;

/**
 * The hour shown while the clock rolls from midnight to `peak`: fast through the early hours, slowing as it lands.
 * A peak in the small hours rolls through a whole day first, so the clock always visibly turns.
 */
function useRollingHour(peak: number): { hour: number; landed: boolean } {
  const [step, setStep] = useState(0);
  const steps = peak < 6 ? peak + 24 : peak;
  useEffect(() => {
    let i = 0;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      i++;
      setStep(i);
      if (i < steps) timer = setTimeout(tick, 45 + 230 * Math.pow(i / steps, 4));
    };
    timer = setTimeout(tick, ROLL_FROM);
    return () => clearTimeout(timer);
  }, [steps]);
  return { hour: step % 24, landed: step >= steps };
}

export function ClockCard({ summary: s, box, insets }: CardProps) {
  const persona = personaOf(s);
  const peak = s.hours.indexOf(Math.max(...s.hours));
  const { hour, landed } = useRollingHour(peak);
  const c = ACCENT.clock;
  const width = contentWidth(box.width);
  const clockSize = Math.round(Math.min(84, width / (8 * 0.6)));
  const personaSize = persona ? fitLine(persona.title, width, 56, 30) : 56;
  return (
    <>
      <GlowField palette={FX_PALETTES.violet} seed={7} />
      <Body insets={insets}>
        <BlurIn delay={150}>
          <Text style={kit.kicker} color={soft(c, 0.85)}>
            {t('YOU PRESSED PLAY MOST AT')}
          </Text>
        </BlurIn>
        <View style={{ height: Math.round(clockSize * 1.15), justifyContent: 'center', marginTop: 8 }}>
          <Ticker
            text={clockLabel(hour)}
            duration={landed ? 520 : 200}
            color={c}
            style={{ fontSize: clockSize, lineHeight: Math.round(clockSize * 1.1), fontWeight: '900', letterSpacing: -clockSize * 0.035, fontVariant: ['tabular-nums'] }}
          />
        </View>
        <View style={{ width: '100%', marginTop: 30 }}>
          <HourBars hours={s.hours} peak={peak} color={c} dim={soft(c, 0.38)} height={Math.min(120, Math.round(box.height * 0.14))} delay={650} />
        </View>
        {persona ? (
          <BlurIn delay={3300} style={{ marginTop: 40, alignItems: 'center' }}>
            <Text style={kit.kicker} color={soft(c, 0.85)}>
              {t('YOUR LISTENING PERSONALITY')}
            </Text>
            <Text style={[kit.headline, { fontSize: personaSize, lineHeight: Math.round(personaSize * 1.08), letterSpacing: -personaSize * 0.045, marginTop: 8 }]} color={c} numberOfLines={1}>
              {persona.title}
            </Text>
            <Text style={[kit.lead, { marginTop: 8 }]} color={soft(c, 0.8)}>
              {persona.line}
            </Text>
          </BlurIn>
        ) : null}
      </Body>
    </>
  );
}
