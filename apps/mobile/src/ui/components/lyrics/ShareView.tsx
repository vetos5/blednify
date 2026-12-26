import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { AppTrack } from '@/core';
import { errorMessage } from '@/ui/actions';
import { IconButton } from '@/ui/components/IconButton';
import { PrimaryButton } from '@/ui/components/PrimaryButton';
import { Segmented } from '@/ui/components/Segmented';
import { Text } from '@/ui/components/Text';
import { showToast } from '@/ui/overlay';
import { shareViewImage } from '@/ui/share-image';
import { makeStyles, radius, space, useColors } from '@/ui/theme';

import { CAPTURE_WIDTH, cardHeight, ShareCard, type CardLook, type CardShape } from './ShareCard';
import { useCardArt } from './useCardArt';
import { msg, t } from '@/i18n';

const LOOKS: readonly { value: CardLook; label: string }[] = [
  { value: 'gradient', label: msg('Gradient') },
  { value: 'blurred', label: msg('Blurred') },
  { value: 'paper', label: msg('Paper') },
];
const SHAPES: readonly { value: CardShape; label: string }[] = [
  { value: 'story', label: msg('Story') },
  { value: 'square', label: msg('Square') },
];

/** The picked lines on a card: choose a look and a shape, then share or save the picture. */
export function ShareView({ track, lines, onClose }: { track: AppTrack; lines: readonly string[]; onClose: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [look, setLook] = useState<CardLook>('gradient');
  const [shape, setShape] = useState<CardShape>('story');
  const [stage, setStage] = useState<{ width: number; height: number } | null>(null);
  const [sharing, setSharing] = useState(false);
  const art = useCardArt(track.artworkUri);
  const [loaded, setLoaded] = useState(false);
  const capture = useRef<ComponentRef<typeof View>>(null);
  // A cover that never reports back (a phone offline) must not hold the button for good.
  useEffect(() => {
    if (!art?.cover) return;
    const t = setTimeout(() => setLoaded(true), 4000);
    return () => clearTimeout(t);
  }, [art?.cover]);
  const ready = !!art && (!art.cover || loaded);

  const share = async () => {
    setSharing(true);
    try {
      const name = `blednify-lyrics-${track.title.replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase()}`;
      await shareViewImage(capture, name, t('Share lyrics'));
    } catch (e) {
      showToast(errorMessage(e), 'error');
    } finally {
      setSharing(false);
    }
  };

  // The largest preview that fits the space above the controls.
  const width = stage ? Math.floor(Math.min(stage.width, shape === 'story' ? (stage.height * 9) / 16 : stage.height)) : 0;
  const card = art
    ? { look, shape, lines, art, title: track.title, artist: track.artist, seed: track.album || track.title }
    : null;

  return (
    <View style={[styles.root, { paddingTop: insets.top + space.xs, paddingBottom: insets.bottom + space.md }]}>
      <View style={styles.header}>
        <IconButton icon="arrow-back" label={t('Back to the lines')} onPress={onClose} />
        <Text variant="bodyStrong" style={styles.title}>
          {t(t('Share lyrics'))}
        </Text>
        <View style={styles.headerSpacer} />
      </View>
      <View style={styles.stage} onLayout={(e) => setStage({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
        {card && width > 0 ? (
          <View style={[styles.preview, { width, height: cardHeight(width, shape) }]} aria-label={lines.join(', ')}>
            <ShareCard width={width} {...card} />
          </View>
        ) : null}
      </View>
      <Segmented label={t('Look')} options={LOOKS} value={look} onChange={setLook} />
      <Segmented label={t('Shape')} options={SHAPES} value={shape} onChange={setShape} />
      <PrimaryButton label={t('Share')} icon="share-outline" loading={sharing} disabled={!ready} onPress={() => void share()} />
      {card ? (
        <View style={[styles.offscreen, { width: CAPTURE_WIDTH, left: -CAPTURE_WIDTH * 2 }]} pointerEvents="none" aria-hidden importantForAccessibility="no-hide-descendants">
          <View ref={capture} collapsable={false}>
            <ShareCard width={CAPTURE_WIDTH} {...card} onArtLoaded={() => setLoaded(true)} />
          </View>
        </View>
      ) : null}
      {!art ? <Text variant="caption" color={colors.textSecondary} style={styles.title}>{t('Preparing the cover…')}</Text> : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { ...StyleSheet.absoluteFill, backgroundColor: colors.bg, paddingHorizontal: space.xl, gap: space.md },
  header: { flexDirection: 'row', alignItems: 'center', marginHorizontal: -space.md },
  title: { flex: 1, textAlign: 'center' },
  headerSpacer: { width: 44 },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  preview: { borderRadius: radius.lg, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: colors.borderStrong },
  offscreen: { position: 'absolute', top: 0 },
}));
