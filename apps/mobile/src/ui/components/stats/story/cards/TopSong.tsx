import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Artwork } from '@/ui/components/Artwork';
import { FX_PALETTES, ThermalRibbons } from '@/ui/components/stats/fx';
import { BlurIn, Breathe, CoverMosaic, WordsIn } from '@/ui/components/stats/motion';
import { Text } from '@/ui/components/Text';
import { plural } from '@/ui/format';
import { listenTime } from '@/ui/stats-range';

import { ACCENT, Body, kit, soft, type CardProps } from '../kit';
import { Phases } from '../Phases';
import { t, tn } from '@/i18n';

/** When the mosaic takes over from the opening line. */
const MOSAIC_AT = 2300;
/** If the mosaic never reports landing, reveal the song anyway after this long. */
const LAND_FALLBACK = 6000;

/** The top songs' covers for the mosaic, one per album, the top song's first. */
function mosaicCovers({ summary: s, art }: Pick<CardProps, 'summary' | 'art'>): { uri: string | null; label: string }[] {
  const seen = new Set<string>();
  const out: { uri: string | null; label: string }[] = [];
  s.tracks.forEach((t, i) => {
    const track = art.tracks[i];
    if (i >= art.tracks.length) return;
    const id = track?.artworkUri ?? (t.info.ai || t.info.al || t.key);
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ uri: track?.artworkUri ?? null, label: t.info.al || t.info.t });
  });
  return out;
}

export function TopSongCard({ summary: s, art, box, insets }: CardProps) {
  const t0 = s.tracks[0];
  const c = ACCENT.topSong;
  const covers = mosaicCovers({ summary: s, art });
  return (
    <>
      <ThermalRibbons variant="top" palette={FX_PALETTES.ember} seed={2} />
      <Phases
        at={MOSAIC_AT}
        first={
          <Body insets={insets}>
            <WordsIn text={tn('{count} song kept you company', '{count} songs kept you company', s.tracks.length)} delay={200} stagger={110} color={c} style={kit.headline} />
            <BlurIn delay={1100} style={{ marginTop: 14 }}>
              <Text style={kit.lead} color={soft(c, 0.8)}>
                {t('But one rose above them all.')}
              </Text>
            </BlurIn>
          </Body>
        }
        then={<Reveal covers={covers} uri={art.tracks[0]?.artworkUri ?? null} t0={t0} box={box} insets={insets} />}
      />
    </>
  );
}

function Reveal({
  covers,
  uri,
  t0,
  box,
  insets,
}: {
  covers: { uri: string | null; label: string }[];
  uri: string | null;
  t0: CardProps['summary']['tracks'][number];
  box: CardProps['box'];
  insets: CardProps['insets'];
}) {
  const c = ACCENT.topSong;
  const [landed, setLanded] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLanded(true), LAND_FALLBACK);
    return () => clearTimeout(timer);
  }, []);
  // CoverMosaic lands its hero in the middle of the area it fills, min(width, height) × 0.72 wide, radius 3 %.
  const hero = Math.round(Math.min(box.width, box.height) * 0.72);
  const heroTop = (box.height - hero) / 2;
  const textTop = heroTop + hero + 18;
  return (
    <View style={kit.fill} pointerEvents="none">
      <CoverMosaic covers={covers} focus={0} size={box} onFocused={() => setLanded(true)} />
      {landed ? (
        <>
          {/* Lands exactly over the mosaic's hero, then breathes. */}
          <View style={[styles.hero, { width: hero, height: hero, top: heroTop, left: (box.width - hero) / 2 }]}>
            <Breathe amount={0.025} period={4200}>
              <Artwork uri={uri} label={t0.info.al || t0.info.t} size={hero} radius={Math.round(hero * 0.03)} priority="high" />
            </Breathe>
          </View>
          <View style={[styles.text, { top: textTop, bottom: insets.bottom + 20 }]}>
            <BlurIn delay={80} duration={600}>
              <Text style={kit.kicker} color={c}>
                {t('#1 · YOUR TOP SONG')}
              </Text>
            </BlurIn>
            <BlurIn delay={260} duration={650}>
              <Text style={[kit.headline, styles.title]} color={c} numberOfLines={2}>
                {t0.info.t}
              </Text>
            </BlurIn>
            <BlurIn delay={420} duration={650}>
              <Text style={[kit.lead, styles.artist]} color={soft(c, 0.8)} numberOfLines={1}>
                {t0.info.a}
              </Text>
            </BlurIn>
            <BlurIn delay={700} duration={650}>
              <Text style={[kit.pill, { backgroundColor: soft(c, 0.16) }]} color={c}>
                {`${plural(t0.plays, 'play')} · ${listenTime(t0.ms)}`}
              </Text>
            </BlurIn>
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { position: 'absolute' },
  text: { position: 'absolute', left: 24, right: 24, alignItems: 'center', gap: 6 },
  title: { fontSize: 32, lineHeight: 35, letterSpacing: -1.3, marginTop: 4 },
  artist: { marginBottom: 8 },
});
