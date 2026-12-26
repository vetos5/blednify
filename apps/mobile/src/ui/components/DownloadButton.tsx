import { Pressable, StyleSheet, View } from 'react-native';

import { cancelDownload, downloadTracks, removeDownload, useDownloadState, type AppTrack, fileStorageSupported } from '@/core';

import { attempt } from '../actions';
import { haptics } from '../haptics';
import { makeStyles, useColors } from '../theme';
import { Icon } from './Icon';
import { confirm } from './ConfirmSheet';
import { IconButton } from './IconButton';
import { ProgressRing } from './ProgressRing';
import { t } from '@/i18n';

/** Download state toggle for a single remote track. Local (imported) tracks show an "on device" badge. */
export function DownloadButton({ track, size = 24 }: { track: AppTrack; size?: number }) {
  const styles = useStyles();
  const colors = useColors();
  const { status, progress } = useDownloadState(track.key);

  if (!fileStorageSupported) return null;
  if (track.origin === 'local') {
    return <IconButton icon="phone-portrait-outline" label={t('Stored on this device')} size={size} color={colors.textSecondary} disabled />;
  }
  if (status === 'queued' || status === 'downloading') {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('Downloading {percent} percent. Cancel', { percent: Math.round(progress * 100) })}
        onPress={() => {
          haptics.tap();
          cancelDownload(track.key);
        }}
        style={styles.box}>
        <View style={styles.ring}>
          <ProgressRing progress={status === 'queued' ? 0 : progress} size={size} />
        </View>
        <Icon name="stop" size={Math.round(size * 0.4)} color={colors.accentText} />
      </Pressable>
    );
  }
  if (status === 'done') {
    return (
      <IconButton
        icon="arrow-down-circle"
        label={t('Downloaded. Remove download')}
        size={size}
        color={colors.accentText}
        onPress={() =>
          confirm({
            title: t('Remove download?'),
            message: t('“{title}” will still be available to stream.', { title: track.title }),
            confirmLabel: t('Remove'),
            destructive: true,
            onConfirm: () => void attempt(removeDownload(track.key), t('Download removed')),
          })
        }
      />
    );
  }
  return (
    <IconButton
      icon={status === 'error' ? 'alert-circle-outline' : 'arrow-down-circle-outline'}
      label={status === 'error' ? t('Download failed. Retry') : t('Download')}
      size={size}
      color={status === 'error' ? colors.danger : colors.text}
      haptic
      onPress={() => downloadTracks([track])}
    />
  );
}

const useStyles = makeStyles(() => ({
  box: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  ring: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
}));
