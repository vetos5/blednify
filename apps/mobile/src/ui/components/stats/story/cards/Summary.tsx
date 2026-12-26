import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { StyleSheet, View } from 'react-native';

import { personaOf } from '@/core';
import { errorMessage } from '@/ui/actions';
import { Artwork } from '@/ui/components/Artwork';
import { BrandMark } from '@/ui/components/BrandMark';
import { PrimaryButton } from '@/ui/components/PrimaryButton';
import { FX_PALETTES, GlowField, textureDataUri, useFxReady } from '@/ui/components/stats/fx';
import { BlurIn } from '@/ui/components/stats/motion';
import { Text } from '@/ui/components/Text';
import { showToast } from '@/ui/overlay';
import { shareViewImage } from '@/ui/share-image';
import { minutesOf } from '@/ui/stats-range';

import { Body, fitFont, kit, type CardProps } from '../kit';
import { isTv } from '@/ui/tv/tv';
import { TV_FIRST } from '@/ui/tv/FocusScope';

const W = '#FFFFFF';
const W2 = 'rgba(255,255,255,0.74)';
/** Printed on the shared image so people who see it can find the app. */
const SITE = 'vetos5.github.io/blednify';
/** Shown until (or instead of, without Skia) the rendered texture. */
const FALLBACK = ['#3B0B4F', '#120914', '#06303F'] as const;
const SHADE = ['rgba(5,5,8,0.08)', 'rgba(5,5,8,0.38)', 'rgba(5,5,8,0.72)'] as const;

/**
 * A still of the thermal texture sized to the share card, as a data URI: the card is captured as a picture, and a
 * live Skia canvas may not show up in the capture.
 */
function useTexture(size: { width: number; height: number } | null): string | null {
  const ready = useFxReady();
  const [uri, setUri] = useState<string | null>(null);
  const w = size ? Math.round(size.width) : 0;
  const h = size ? Math.round(size.height) : 0;
  useEffect(() => {
    if (!ready || !w || !h) return;
    let live = true;
    textureDataUri('thermal', { width: w, height: h, seed: 3, palette: FX_PALETTES.thermal, time: 6 })
      .then((u) => {
        if (live) setUri(u);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [ready, w, h]);
  return uri;
}

export function SummaryCard({ summary: s, title, art, box, insets, touch, onReplay }: CardProps) {
  const shareRef = useRef<ComponentRef<typeof View>>(null);
  const [sharing, setSharing] = useState(false);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const texture = useTexture(size);
  const compact = box.height < 720;
  const empty = s.plays === 0 && s.ms < 60_000;

  const share = async () => {
    setSharing(true);
    try {
      await shareViewImage(shareRef, `blednify-encore-${title.replace(/\W+/g, '-').toLowerCase()}`, `My ${title} on Blednify`);
    } catch (e) {
      showToast(errorMessage(e), 'error');
    } finally {
      setSharing(false);
    }
  };

  return (
    <>
      <GlowField palette={FX_PALETTES.thermal} seed={21} intensity={0.55} />
      <Body insets={insets} align="stretch" pointerEvents="box-none">
        <BlurIn duration={650} from="below" style={styles.cardWrap}>
          <View
            ref={shareRef}
            collapsable={false}
            style={styles.card}
            onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
            <LinearGradient colors={FALLBACK} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={kit.fill} />
            {texture ? <Image source={{ uri: texture }} style={kit.fill} contentFit="cover" transition={250} accessibilityLabel="" /> : null}
            <LinearGradient colors={SHADE} start={{ x: 0.5, y: 0 }} end={{ x: 0.5, y: 1 }} style={kit.fill} />
            <ShareContent
              summary={s}
              title={title}
              cover={art.tracks[0]?.artworkUri ?? null}
              compact={compact}
              width={size?.width ?? Math.min(box.width - 48, 440)}
            />
          </View>
        </BlurIn>
        <BlurIn delay={350} duration={600} style={styles.passThrough}>
          <View style={styles.actions}>
            {empty || isTv ? null : (
              <PrimaryButton label="Share" icon="share-outline" onPress={() => void share()} loading={sharing} style={[kit.flex, { height: touch }]} />
            )}
            <PrimaryButton nativeID={TV_FIRST} label="Replay" icon="refresh" variant="surface" onPress={onReplay} style={[kit.flex, { height: touch }]} />
          </View>
        </BlurIn>
      </Body>
    </>
  );
}

/** What the picture says. Plain views only: it has to survive a capture. */
function ShareContent({
  summary: s,
  title,
  cover,
  compact,
  width,
}: {
  summary: CardProps['summary'];
  title: string;
  cover: string | null;
  compact: boolean;
  width: number;
}) {
  const persona = personaOf(s);
  const rows = compact ? 4 : 5;
  const minutes = minutesOf(s.ms).toLocaleString();
  // Two columns inside the padding; web has no adjustsFontSizeToFit, so the big values are sized to fit.
  const col = (width - (compact ? 40 : 48) - 16) / 2;
  const titleSize = fitFont(title, width - (compact ? 40 : 48) - (compact ? 84 : 112) - 16, 36, 20, 0.6);
  const bigSize = Math.min(fitFont(minutes, col, 32, 18, 0.6), persona ? fitFont(persona.title, col, 32, 18, 0.58) : 32);
  return (
    <View style={[styles.content, compact && styles.contentCompact]}>
      <View style={styles.head}>
        <Artwork uri={cover} label={s.tracks[0]?.info.al ?? '♪'} size={compact ? 84 : 112} radius={8} fallbackIcon={s.tracks[0] ? undefined : 'musical-note'} />
        <View style={kit.flex}>
          <Text style={styles.kicker} color={W2}>
            MY ENCORE
          </Text>
          <Text style={[styles.title, { fontSize: titleSize, lineHeight: Math.round(titleSize * 1.06) }]} color={W} numberOfLines={2}>
            {title}
          </Text>
        </View>
      </View>
      {s.tracks.length === 0 ? (
        <Text style={styles.item} color={W2}>
          Nothing played yet. Your story fills in as you listen.
        </Text>
      ) : (
        <ListsAndTotals summary={s} rows={rows} minutes={minutes} bigSize={bigSize} />
      )}
      <View style={styles.foot}>
        <BrandMark size={20} />
        <Text style={styles.brand} color={W}>
          Blednify
        </Text>
        <Text style={styles.site} color={W2} numberOfLines={1}>
          {SITE}
        </Text>
      </View>
    </View>
  );
}

function ListsAndTotals({ summary: s, rows, minutes, bigSize }: { summary: CardProps['summary']; rows: number; minutes: string; bigSize: number }) {
  const persona = personaOf(s);
  return (
    <>
      <View style={styles.cols}>
        <View style={kit.flex}>
          <Text style={styles.label} color={W2}>
            Top artists
          </Text>
          {s.artists.slice(0, rows).map((a, i) => (
            <Text key={a.name} style={styles.item} color={W} numberOfLines={1}>
              <Text style={styles.num} color={W2}>{`${i + 1}  `}</Text>
              {a.name}
            </Text>
          ))}
        </View>
        <View style={kit.flex}>
          <Text style={styles.label} color={W2}>
            Top songs
          </Text>
          {s.tracks.slice(0, rows).map((t, i) => (
            <Text key={t.key} style={styles.item} color={W} numberOfLines={1}>
              <Text style={styles.num} color={W2}>{`${i + 1}  `}</Text>
              {t.info.t}
            </Text>
          ))}
        </View>
      </View>
      <View style={styles.cols}>
        <View style={kit.flex}>
          <Text style={styles.label} color={W2}>
            Minutes listened
          </Text>
          <Text style={[styles.big, { fontSize: bigSize, lineHeight: Math.round(bigSize * 1.1) }]} color={W} numberOfLines={1}>
            {minutes}
          </Text>
        </View>
        {persona ? (
          <View style={kit.flex}>
            <Text style={styles.label} color={W2}>
              Listening personality
            </Text>
            <Text style={[styles.big, { fontSize: bigSize, lineHeight: Math.round(bigSize * 1.1) }]} color={W} numberOfLines={2}>
              {persona.title}
            </Text>
          </View>
        ) : null}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  // The picture itself takes no touches: a tap on its left third still goes back a card.
  cardWrap: { width: '100%', maxWidth: 440, alignSelf: 'center', pointerEvents: 'none' },
  passThrough: { pointerEvents: 'box-none' },
  card: { borderRadius: 24, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)', backgroundColor: '#0C0A10' },
  content: { padding: 24, gap: 26 },
  contentCompact: { padding: 20, gap: 16 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  kicker: { fontSize: 13, lineHeight: 17, fontWeight: '900', letterSpacing: 1.8 },
  title: { fontSize: 36, lineHeight: 38, fontWeight: '900', letterSpacing: -1.6, marginTop: 2 },
  cols: { flexDirection: 'row', gap: 16 },
  label: { fontSize: 13, lineHeight: 17, fontWeight: '800', marginBottom: 6 },
  item: { fontSize: 17, lineHeight: 24, fontWeight: '900', letterSpacing: -0.3 },
  num: { fontSize: 14, fontWeight: '800', fontVariant: ['tabular-nums'] },
  big: { fontSize: 32, lineHeight: 36, fontWeight: '900', letterSpacing: -1.4 },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brand: { fontSize: 15, lineHeight: 20, fontWeight: '900', letterSpacing: -0.2 },
  site: { flex: 1, textAlign: 'right', fontSize: 12, lineHeight: 16, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: 12, marginTop: 16, width: '100%', maxWidth: 440, alignSelf: 'center' },
});
