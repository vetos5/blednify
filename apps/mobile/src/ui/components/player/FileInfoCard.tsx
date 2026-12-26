import { Platform, StyleSheet, View } from 'react-native';

import {
  formatSampleRate,
  servedSampleRate,
  useServerTrack,
  type AppTrack,
  type QualityLevel,
} from '@/core';
import { Icon, type IconName } from '@/ui/components/Icon';
import { SilverWindow, useSilverWindows } from '@/ui/components/SilverWindow';
import { Text } from '@/ui/components/Text';
import { usePlayingQuality } from '@/ui/playing-quality';
import { makeStyles, radius, space, useColors } from '@/ui/theme';
import { useSurfaceFinish } from '../../chrome';
import { t, msg } from '@/i18n';

const LEVEL_LABEL: Record<QualityLevel, string> = {
  lossless: msg('Lossless'),
  high: msg('Good quality'),
  reduced: msg('Reduced by your setting'),
  low: msg('Low quality'),
  unknown: msg('Unknown quality'),
};
const LEVEL_ICON: Record<QualityLevel, IconName> = {
  lossless: 'checkmark-circle',
  high: 'checkmark-circle',
  reduced: 'information-circle-outline',
  low: 'alert-circle',
  unknown: 'information-circle-outline',
};

/** Player card: audio format, bitrate (amber when low for its format), sample rate and the song's tags. */
export function FileInfoCard({ track }: { track: AppTrack }) {
  return (
    <SilverWindow title={t('About the file')}>
      <FileInfo track={track} inWindow={useSilverWindows()} />
    </SilverWindow>
  );
}

/** `inWindow`: the Silver window around it draws the card and the title. */
function FileInfo({ track, inWindow }: { track: AppTrack; inWindow: boolean }) {
  const styles = useStyles();
  const finish = useSurfaceFinish();
  const colors = useColors();
  // Stored copies (likes, queue) may predate the server's stream details: ask for the current ones.
  const { track: fresh } = useServerTrack(track.origin === 'remote' ? track.id : '');
  const file = fresh ?? track;
  const { download, kind, original, served, q, badge, playback, spatializer, compatibility } = usePlayingQuality(file);
  const low = q.level === 'low';
  const tone = low ? colors.warning : q.level === 'unknown' || q.level === 'reduced' ? colors.textSecondary : colors.success;

  const bitrate = q.kbps ? t('{n} kbps', { n: `${q.estimated ? '≈ ' : ''}${q.kbps}` }) : null;
  const rows: [string, string][] = [];
  // A converted copy (AAC) has no bit depth, and the server may have resampled it: show what is on the phone, not the original's.
  const rate = served ? (file.sampleRate ? servedSampleRate(file.sampleRate, kind) : null) : file.sampleRate;
  if (rate) rows.push([t('Sample rate'), formatSampleRate(rate)]);
  if (file.bitDepth && !served) rows.push([t('Bit depth'), `${file.bitDepth}-bit`]);
  if (file.genre) rows.push([t('Genre'), file.genre]);
  if (file.year) rows.push([t('Year'), String(file.year)]);
  if (file.trackNumber) rows.push([t('Track'), file.discNumber ? t('{track} · disc {disc}', { track: file.trackNumber, disc: file.discNumber }) : String(file.trackNumber)]);

  return (
    <View style={inWindow ? styles.inWindow : [styles.card, finish]}>
      {inWindow ? null : <Text variant="subheading">{t('About the file')}</Text>}
      <View style={styles.hero}>
        <Text variant="heading" color={low ? colors.warning : colors.text} style={styles.flex} numberOfLines={1}>
          {[q.format, bitrate].filter(Boolean).join(' · ')}
        </Text>
        <View style={[styles.pill, { backgroundColor: `${tone}29`, borderColor: `${tone}66` }]}>
          <Icon name={LEVEL_ICON[q.level]} size={14} color={tone} />
          <Text variant="caption" color={tone} style={styles.pillText}>
            {compatibility ? t('Compatible audio') : t(LEVEL_LABEL[q.level])}
          </Text>
        </View>
      </View>
      {badge ? <Text variant="caption" color={colors.textSecondary}>{badge}</Text> : null}
      {playback ? <Text variant="caption" color={colors.textSecondary}>{playback}</Text> : null}
      {Platform.OS === 'android' && spatializer ? (
        <Text variant="caption" color={colors.textSecondary}>
          {spatializer.available ? spatializer.enabled ? t('Android spatial audio is on') : t('Android spatial audio is off') : t('Android spatial audio is unavailable')}
        </Text>
      ) : null}
      {served && !compatibility ? (
        <Text variant="caption" color={colors.textSecondary}>
          {t(download ? msg('Downloaded below the original: {quality} on the server.') : msg('Streaming below the original: {quality} on the server.'), { quality: [original.format, original.kbps ? t('{n} kbps', { n: `${original.estimated ? '≈ ' : ''}${original.kbps}` }) : null].filter(Boolean).join(' · ') })}
        </Text>
      ) : null}
      {low && q.goodFrom ? (
        <Text variant="caption" color={colors.textSecondary}>
          {t('{format} sounds best from {kbps} kbps.', { format: q.format, kbps: q.goodFrom })}
        </Text>
      ) : null}
      {rows.length ? (
        <View style={styles.rows}>
          {rows.map(([label, value]) => (
            <View key={label} style={styles.row}>
              <Text variant="caption" color={colors.textSecondary}>
                {label}
              </Text>
              <Text variant="bodyStrong" numberOfLines={1} style={styles.value}>
                {value}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: space.lg,
    gap: space.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  inWindow: { padding: space.md, gap: space.md },
  hero: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  flex: { flex: 1, minWidth: 0 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingHorizontal: space.sm,
    paddingVertical: 4,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pillText: { fontWeight: '700' },
  rows: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: space.sm, gap: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.lg },
  value: { flexShrink: 1, textAlign: 'right' },
}));
