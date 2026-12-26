import { StyleSheet, View } from 'react-native';

import { Artwork } from '@/ui/components/Artwork';
import { FX_PALETTES, ThermalRibbons } from '@/ui/components/stats/fx';
import { StaggerIn, WordsIn } from '@/ui/components/stats/motion';
import { Text } from '@/ui/components/Text';
import { plural } from '@/ui/format';

import { ACCENT, Body, kit, soft, type CardProps } from '../kit';
import { t } from '@/i18n';

export function SongsCard({ summary: s, art, box, insets }: CardProps) {
  const c = ACCENT.songs;
  const top = s.tracks.slice(0, 5);
  const thumb = box.height >= 720 ? 60 : 50;
  return (
    <>
      <ThermalRibbons variant="diagonal" palette={FX_PALETTES.aurora} seed={9} />
      <Body insets={insets} align="stretch">
        <WordsIn text={t('Your top songs')} delay={200} stagger={120} color={c} style={kit.headline} />
        <StaggerIn delay={750} stagger={220} from="right" style={styles.list}>
          {top.map((t, i) => (
            <View key={t.key} style={[styles.row, i > 0 && styles.rule]}>
              <Text style={styles.rank} color={i === 0 ? c : soft(c, 0.7)}>
                {i + 1}
              </Text>
              <Artwork uri={art.tracks[i]?.artworkUri} label={t.info.al || t.info.t} size={thumb} radius={6} />
              <View style={kit.flex}>
                <Text style={i === 0 ? styles.titleHero : styles.title} color={c} numberOfLines={1}>
                  {t.info.t}
                </Text>
                <Text style={styles.sub} color={soft(c, 0.72)} numberOfLines={1}>
                  {`${t.info.a} · ${plural(t.plays, 'play')}`}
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
  rank: { width: 26, fontSize: 22, lineHeight: 26, fontWeight: '900', fontVariant: ['tabular-nums'], textAlign: 'center' },
  titleHero: { fontSize: 24, lineHeight: 28, fontWeight: '900', letterSpacing: -0.9 },
  title: { fontSize: 20, lineHeight: 24, fontWeight: '900', letterSpacing: -0.7 },
  sub: { fontSize: 14, lineHeight: 19, fontWeight: '800', marginTop: 2 },
});
