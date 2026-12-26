import { FlashList } from '@shopify/flash-list';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  cancelDownload,
  clearFailedDownloads,
  downloadTracks,
  formatBytes,
  retryFailedDownloads,
  useDownloadProgress,
  useDownloads,
  useSettings,
  type ActiveDownload,
} from '@/core';
import { Backdrop } from '@/ui/components/Backdrop';
import { Artwork } from '@/ui/components/Artwork';
import { EmptyState } from '@/ui/components/EmptyState';
import { Icon } from '@/ui/components/Icon';
import { IconButton } from '@/ui/components/IconButton';
import { ListRow } from '@/ui/components/ListRow';
import { ScreenHeader } from '@/ui/components/ScreenHeader';
import { Text } from '@/ui/components/Text';
import { plural } from '@/ui/format';
import { nav } from '@/ui/nav';
import { cardEdge, makeStyles, radius, space, TRACK_ROW_HEIGHT, useColors } from '@/ui/theme';
import { locale, t } from '@/i18n';

function statusLabel(item: ActiveDownload, progress: number) {
  if (item.status === 'queued') return t('Waiting…');
  if (item.status === 'error') return item.retrying ? t('Retrying soon…') : t('Failed · {error}', { error: item.error ? t(item.error) : t('tap retry') });
  return t('Downloading · {percent}%', { percent: Math.round(progress * 100) });
}

/** A download row, or a section header between the rows still in progress and the failed ones. */
type ListItem = ActiveDownload | { header: string; failed?: boolean };

const isFailed = (a: ActiveDownload) => a.status === 'error' && !a.retrying;

export default function DownloadsScreen() {
  const styles = useStyles();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { active, completedCount, bytesUsed } = useDownloads();
  const { downloadOnWifiOnly } = useSettings();
  // Rows with an automatic retry pending aren't failed yet: they stay in progress.
  const { data } = useMemo(() => {
    const going = active.filter((a) => !isFailed(a));
    const stuck = active.filter(isFailed);
    const list: ListItem[] = [];
    if (going.length) list.push({ header: t('IN PROGRESS · {n}', { n: going.length }) }, ...going);
    if (stuck.length) list.push({ header: t('FAILED · {n}', { n: stuck.length }), failed: true }, ...stuck);
    return { data: list };
  }, [active]);

  return (
    <View style={styles.root}>
      <Backdrop />
      <ScreenHeader title={t('Downloads')} />
      <FlashList
        data={data}
        keyExtractor={(a) => ('header' in a ? a.header.split(' ')[0] : a.track.key)}
        getItemType={(a) => ('header' in a ? 'header' : 'row')}
        contentContainerStyle={{ paddingBottom: insets.bottom + space.xl }}
        ListHeaderComponent={
          <View>
            <View style={styles.summary}>
              <View style={styles.stat}>
                <Text variant="title">{formatBytes(bytesUsed)}</Text>
                <Text variant="caption">{t('Storage used')}</Text>
              </View>
              <View style={styles.divider} />
              <View style={styles.stat}>
                <Text variant="title">{completedCount.toLocaleString(locale())}</Text>
                <Text variant="caption">{completedCount === 1 ? t('Song offline') : t('Songs offline')}</Text>
              </View>
            </View>
            <View style={styles.note}>
              <Icon name={downloadOnWifiOnly ? 'wifi' : 'cellular'} size={16} color={colors.textSecondary} />
              <Text variant="caption" style={styles.flex}>
                {downloadOnWifiOnly ? t('Downloads run on Wi-Fi only.') : t('Downloads may use mobile data.')}
              </Text>
            </View>
            <ListRow
              leading={<Artwork uri={null} label={t('Downloaded')} size={44} fallbackIcon="arrow-down" />}
              title={t('Downloaded music')}
              subtitle={plural(completedCount, 'song')}
              chevron
              onPress={() => nav.library('downloaded')}
            />
          </View>
        }
        ListEmptyComponent={
          <EmptyState
            icon="checkmark-done-outline"
            title={t('No active downloads')}
            message={t('Download songs from the player or any song’s menu to listen offline.')}
          />
        }
        renderItem={({ item }) =>
          'header' in item ? (
            // The failed count is said once, here; the section's own actions sit next to it.
            <View style={styles.sectionRow}>
              <Text variant="micro" style={[styles.flex, styles.sectionText]} accessibilityRole="header">
                {item.header}
              </Text>
              {item.failed ? (
                <>
                  <IconButton icon="refresh" label={t('Retry all failed downloads')} size={20} onPress={() => retryFailedDownloads()} />
                  <IconButton
                    icon="trash-outline"
                    label={t('Clear failed downloads')}
                    size={20}
                    color={colors.textSecondary}
                    onPress={clearFailedDownloads}
                  />
                </>
              ) : null}
            </View>
          ) : (
            <ActiveRow item={item} />
          )
        }
      />
    </View>
  );
}

function ActiveRow({ item }: { item: ActiveDownload }) {
  const styles = useStyles();
  const colors = useColors();
  const { track, status } = item;
  const progress = useDownloadProgress(track.key);
  const failed = isFailed(item);
  return (
    <View style={styles.row}>
      <Artwork uri={track.artworkUri} label={track.album || track.title} size={44} recyclingKey={track.key} />
      <View style={styles.meta}>
        <Text variant="bodyStrong" numberOfLines={1}>
          {track.title}
        </Text>
        <Text variant="caption" numberOfLines={1} color={failed ? colors.danger : colors.textSecondary}>
          {statusLabel(item, progress)}
        </Text>
        <View style={styles.bar}>
          <View style={[styles.barFill, { width: `${Math.round((status === 'downloading' ? progress : 0) * 100)}%` }]} />
        </View>
      </View>
      {failed ? <IconButton icon="refresh" label={t('Retry download')} onPress={() => downloadTracks([track])} /> : null}
      <IconButton
        icon="close"
        label={failed ? t('Dismiss failed download') : t('Cancel download')}
        color={colors.textSecondary}
        onPress={() => cancelDownload(track.key)}
      />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: space.lg,
    marginTop: space.sm,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    ...cardEdge(colors),
  },
  stat: { flex: 1, gap: 2 },
  divider: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', backgroundColor: colors.borderStrong, marginHorizontal: space.lg },
  note: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.md },
  sectionRow: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingLeft: space.lg, paddingRight: space.sm, paddingTop: space.sm },
  sectionText: { paddingVertical: space.sm },
  row: { minHeight: TRACK_ROW_HEIGHT + 8, paddingVertical: space.xs, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingLeft: space.lg, paddingRight: space.sm },
  meta: { flex: 1, minWidth: 0, gap: 3 },
  bar: { height: 3, borderRadius: 2, backgroundColor: colors.surface3, overflow: 'hidden' },
  barFill: { height: '100%', backgroundColor: colors.accent },
}));
