import { Platform, StyleSheet, View } from 'react-native';
import { useStore } from 'zustand';

import {
  formatSampleRate,
  servedSampleRate,
  useServerTrack,
  type AppTrack,
  type QualityLevel,
} from '@/core';
import { castStore } from '@/core/player/cast';
import { usePlayer } from '@/core/player/store';
import { roomStore } from '@/core/rooms/client';
import { useSound } from '@/core/sound';
import { hasUsbSound, useUsbReport } from '@/core/usb-sound';
import { usbFileCaption } from '@/core/usb-sound-pure';
import { Icon, type IconName } from '@/ui/components/Icon';
import { SilverWindow, useSilverWindows } from '@/ui/components/SilverWindow';
import { Text } from '@/ui/components/Text';
import { usePlayingQuality } from '@/ui/playing-quality';
import { makeStyles, radius, space, useColors } from '@/ui/theme';
import { useSurfaceFinish } from '../../chrome';

const LEVEL_LABEL: Record<QualityLevel, string> = {
  lossless: 'Lossless',
  high: 'Good quality',
  reduced: 'Reduced by your setting',
  low: 'Low quality',
  unknown: 'Unknown quality',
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
    <SilverWindow title="About the file">
      <FileInfo track={track} inWindow={useSilverWindows()} />
    </SilverWindow>
  );
}

/** `inWindow`: the Silver window around it draws the card and the title. */
function FileInfo({ track, inWindow }: { track: AppTrack; inWindow: boolean }) {
  const styles = useStyles();
  const usbEnabled = useSound((s) => s.bitPerfectUsb);
  const usb = useUsbReport();
  const inRoom = useStore(roomStore, (s) => !!s.id);
  const casting = useStore(castStore, (s) => !!s.name);
  const current = usePlayer((s) => s.current?.key === track.key);
  const finish = useSurfaceFinish();
  const colors = useColors();
  // Stored copies (likes, queue) may predate the server's stream details: ask for the current ones.
  const { track: fresh } = useServerTrack(track.origin === 'remote' ? track.id : '');
  const t = fresh ?? track;
  const { download, kind, original, served, q, badge, playback, spatializer, compatibility } = usePlayingQuality(t);
  const usbLine = usbFileCaption({
    android: Platform.OS === 'android', supported: hasUsbSound, enabled: usbEnabled,
    converted: !!served, inRoom, casting, report: current ? usb : undefined,
  });
  const low = q.level === 'low';
  const tone = low ? colors.warning : q.level === 'unknown' || q.level === 'reduced' ? colors.textSecondary : colors.success;

  const bitrate = q.kbps ? `${q.estimated ? '≈ ' : ''}${q.kbps} kbps` : null;
  const rows: [string, string][] = [];
  // A converted copy (AAC) has no bit depth, and the server may have resampled it: show what is on the phone, not the original's.
  const rate = served ? (t.sampleRate ? servedSampleRate(t.sampleRate, kind) : null) : t.sampleRate;
  if (rate) rows.push(['Sample rate', formatSampleRate(rate)]);
  if (t.bitDepth && !served) rows.push(['Bit depth', `${t.bitDepth}-bit`]);
  if (t.genre) rows.push(['Genre', t.genre]);
  if (t.year) rows.push(['Year', String(t.year)]);
  if (t.trackNumber) rows.push(['Track', t.discNumber ? `${t.trackNumber} · disc ${t.discNumber}` : String(t.trackNumber)]);

  return (
    <View style={inWindow ? styles.inWindow : [styles.card, finish]}>
      {inWindow ? null : <Text variant="subheading">About the file</Text>}
      <View style={styles.hero}>
        <Text variant="heading" color={low ? colors.warning : colors.text} style={styles.flex} numberOfLines={1}>
          {[q.format, bitrate].filter(Boolean).join(' · ')}
        </Text>
        <View style={[styles.pill, { backgroundColor: `${tone}29`, borderColor: `${tone}66` }]}>
          <Icon name={LEVEL_ICON[q.level]} size={14} color={tone} />
          <Text variant="caption" color={tone} style={styles.pillText}>
            {compatibility ? 'Compatible audio' : LEVEL_LABEL[q.level]}
          </Text>
        </View>
      </View>
      {badge ? <Text variant="caption" color={colors.textSecondary}>{badge}</Text> : null}
      {usbLine ? <Text variant="caption" color={colors.textSecondary}>{usbLine}</Text> : null}
      {playback ? <Text variant="caption" color={colors.textSecondary}>{playback}</Text> : null}
      {Platform.OS === 'android' && spatializer ? (
        <Text variant="caption" color={colors.textSecondary}>
          {spatializer.available ? `Android spatial audio is ${spatializer.enabled ? 'on' : 'off'}` : 'Android spatial audio is unavailable'}
        </Text>
      ) : null}
      {served && !compatibility ? (
        <Text variant="caption" color={colors.textSecondary}>
          {`${download ? 'Downloaded' : 'Streaming'} below the original: ${[original.format, original.kbps ? `${original.estimated ? '≈ ' : ''}${original.kbps} kbps` : null].filter(Boolean).join(' · ')} on the server.`}
        </Text>
      ) : null}
      {low && q.goodFrom ? (
        <Text variant="caption" color={colors.textSecondary}>
          {q.format} sounds best from {q.goodFrom} kbps.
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
