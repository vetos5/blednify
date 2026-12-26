import { StyleSheet, View } from 'react-native';

import { Artwork } from '@/ui/components/Artwork';
import { FX_PALETTES, SwirlRings } from '@/ui/components/stats/fx';
import { StaggerIn, WordsIn } from '@/ui/components/stats/motion';
import { Text } from '@/ui/components/Text';
import { plural } from '@/ui/format';
import { minutesOf } from '@/ui/stats-range';

import { ACCENT, Body, kit, soft, type CardProps } from '../kit';
import { locale, t } from '@/i18n';

export function ArtistsCard({ summary: s, art, box, insets }: CardProps) {
  const c = ACCENT.artists;
  const top = s.artists.slice(0, 5);
  const roomy = box.height >= 720;
  const hero = roomy ? 92 : 76;
  const thumb = roomy ? 56 : 48;
  return (
    <>
      <SwirlRings palette={FX_PALETTES.thermal} seed={5} />
      <Body insets={insets} align="stretch">
        <WordsIn text={top.length === 1 ? t('Your top artist') : t('Your top artists')} delay={200} stagger={120} color={c} style={kit.headline} />
        <StaggerIn delay={800} stagger={230} from="below" style={styles.list}>
          {top.map((a, i) => (
            <View key={a.name} style={[styles.row, i > 0 && styles.rule]}>
              <Text style={[styles.rank, i === 0 && styles.rankHero]} color={i === 0 ? c : soft(c, 0.7)}>
                {i + 1}
              </Text>
              <Artwork
                uri={art.artists[i]?.artworkUri}
                label={a.name}
                size={i === 0 ? hero : thumb}
                round
                fallbackIcon="person"
                priority={i === 0 ? 'high' : 'normal'}
              />
              <View style={kit.flex}>
                <Text style={i === 0 ? styles.nameHero : styles.name} color={c} numberOfLines={i === 0 ? 2 : 1}>
                  {a.name}
                </Text>
                <Text style={styles.sub} color={soft(c, 0.72)} numberOfLines={1}>
                  {`${plural(a.plays, 'play')} · ${t('{n} min', { n: minutesOf(a.ms).toLocaleString(locale()) })}`}
                </Text>
              </View>
            </View>
          ))}
        </StaggerIn>
      </Body>
    </>
  );
}

const styles = StyleSheet.create({
  list: { marginTop: 26, width: '100%' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.2)' },
  rank: { width: 26, fontSize: 20, lineHeight: 24, fontWeight: '900', fontVariant: ['tabular-nums'], textAlign: 'center' },
  rankHero: { fontSize: 30, lineHeight: 34 },
  nameHero: { fontSize: 32, lineHeight: 34, fontWeight: '900', letterSpacing: -1.4 },
  name: { fontSize: 22, lineHeight: 26, fontWeight: '900', letterSpacing: -0.8 },
  sub: { fontSize: 14, lineHeight: 19, fontWeight: '800', marginTop: 2 },
});
