import { FlashList } from '@shopify/flash-list';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  cancelUpload,
  clearUploads,
  formatBytes,
  pickAndUpload,
  retryUpload,
  useServerStatus,
  useSettings,
  useUploads,
  type UploadItem,
} from '@/core';
import { attempt } from '@/ui/actions';
import { Backdrop } from '@/ui/components/Backdrop';
import { EmptyState } from '@/ui/components/EmptyState';
import { Icon } from '@/ui/components/Icon';
import { IconButton } from '@/ui/components/IconButton';
import { PrimaryButton } from '@/ui/components/PrimaryButton';
import { ScreenHeader } from '@/ui/components/ScreenHeader';
import { Text } from '@/ui/components/Text';
import { nav } from '@/ui/nav';
import { cardEdge, makeStyles, radius, space, TRACK_ROW_HEIGHT, useColors } from '@/ui/theme';
import { t } from '@/i18n';

export default function UploadScreen() {
  const styles = useStyles();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { adminMode, adminToken, serverUrl } = useSettings();
  const status = useServerStatus();
  const { items, active, maxUploadBytes } = useUploads();
  const finished = items.length - active;
  const ready = adminMode && !!adminToken && !!serverUrl;

  return (
    <View style={styles.root}>
      <Backdrop />
      <ScreenHeader
        title={t('Upload to server')}
        right={finished > 0 ? <IconButton icon="trash-bin-outline" label={t('Clear finished')} onPress={clearUploads} /> : null}
      />
      <FlashList
        data={items}
        keyExtractor={(it) => it.id}
        contentContainerStyle={{ paddingBottom: insets.bottom + space.xl }}
        ListHeaderComponent={
          <View style={styles.head}>
            <View style={styles.card}>
              <Text variant="bodyStrong">{t('Add music to your server')}</Text>
              <Text variant="caption">
                {t('Pick audio files on this phone (mp3, flac, m4a, aac, ogg, opus, wav). They are uploaded one by one and appear in everyone’s library.')}
                {maxUploadBytes ? ` ${t('Up to {size} per file.', { size: formatBytes(maxUploadBytes) })}` : ''}
              </Text>
              {!ready ? (
                <View style={styles.warn}>
                  <Icon name="alert-circle" size={16} color={colors.danger} />
                  <Text variant="caption" color={colors.danger} style={styles.flex}>
                    {!serverUrl ? t('Set a server first.') : t('Turn on Admin mode and save the admin token in Settings.')}
                  </Text>
                </View>
              ) : !status.online && !status.isLoading ? (
                <View style={styles.warn}>
                  <Icon name="cloud-offline-outline" size={16} color={colors.textSecondary} />
                  <Text variant="caption" style={styles.flex}>
                    {t('Server looks offline; uploads will fail until it is reachable.')}
                  </Text>
                </View>
              ) : null}
              <PrimaryButton
                label={t('Choose files')}
                icon="cloud-upload-outline"
                onPress={() => void attempt(pickAndUpload())}
                disabled={!ready}
              />
              {!ready ? <PrimaryButton label={t('Open Settings')} icon="settings-outline" variant="surface" onPress={() => nav.settingsPage('admin')} /> : null}
            </View>
            {items.length ? (
              <Text variant="micro" style={styles.section}>
                {active ? t('UPLOADING · {n} LEFT', { n: active }) : t('DONE')}
              </Text>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <EmptyState icon="cloud-upload-outline" title={t('Nothing uploaded yet')} message={t('Files you upload show up here with their progress.')} />
        }
        renderItem={({ item }) => <UploadRow item={item} />}
      />
    </View>
  );
}

function statusText(it: UploadItem): string {
  switch (it.status) {
    case 'queued':
      return t('Waiting · {size}', { size: formatBytes(it.sizeBytes) });
    case 'uploading':
      return t('Uploading · {percent}% of {size}', { percent: Math.round(it.progress * 100), size: formatBytes(it.sizeBytes) });
    case 'done':
      return it.result ? t('Added · {result}', { result: it.result }) : t('Added');
    case 'error':
      return it.error ? t(it.error) : t('Failed');
  }
}

function UploadRow({ item }: { item: UploadItem }) {
  const styles = useStyles();
  const colors = useColors();
  const failed = item.status === 'error';
  const maxUploadBytes = useUploads().maxUploadBytes;
  const done = item.status === 'done';
  return (
    <View style={styles.row}>
      <View style={styles.rowIcon}>
        <Icon
          name={done ? 'checkmark-circle' : failed ? 'alert-circle' : 'musical-note'}
          size={22}
          color={done ? colors.success : failed ? colors.danger : colors.text}
        />
      </View>
      <View style={styles.meta}>
        <Text variant="bodyStrong" numberOfLines={1}>
          {item.name}
        </Text>
        <Text variant="caption" numberOfLines={1} color={failed ? colors.danger : colors.textSecondary}>
          {statusText(item)}
        </Text>
        {item.status === 'uploading' || item.status === 'queued' ? (
          <View style={styles.bar}>
            <View style={[styles.barFill, { width: `${Math.round(item.progress * 100)}%` }]} />
          </View>
        ) : null}
      </View>
      {failed && item.error !== 'Cancelled' && !(maxUploadBytes && item.sizeBytes > maxUploadBytes) ? (
        <IconButton icon="refresh" label={t('Retry upload')} onPress={() => retryUpload(item.id)} />
      ) : item.status === 'uploading' || item.status === 'queued' ? (
        <IconButton icon="close" label={t('Cancel upload')} color={colors.textSecondary} onPress={() => cancelUpload(item.id)} />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  head: { paddingTop: space.sm },
  card: {
    marginHorizontal: space.lg,
    padding: space.lg,
    gap: space.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    ...cardEdge(colors),
  },
  warn: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  section: { paddingHorizontal: space.lg, paddingTop: space.xl, paddingBottom: space.sm },
  row: { minHeight: TRACK_ROW_HEIGHT + 8, paddingVertical: space.xs, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingLeft: space.lg, paddingRight: space.sm },
  rowIcon: { width: 44, height: 44, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface2 },
  meta: { flex: 1, minWidth: 0, gap: 3 },
  bar: { height: 3, borderRadius: 2, backgroundColor: colors.surface3, overflow: 'hidden' },
  barFill: { height: '100%', backgroundColor: colors.accent },
}));
