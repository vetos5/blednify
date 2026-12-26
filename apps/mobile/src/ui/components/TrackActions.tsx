import type { ReactNode } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  cancelDownload,
  deleteFromServer,
  downloadTracks,
  player,
  removeDownload,
  toggleLike,
  uploadLocalTracks,
  useDownloadState,
  useIsLiked,
  useSettings,
  type AppTrack,
  type DownloadStatus,
  fileStorageSupported,
} from '@/core';

import { attempt, confirmDeleteLocal, removeFromPlaylistWithUndo } from '../actions';
import { nav } from '../nav';
import { showSheet, showToast, type SheetAnchor } from '../overlay';
import { openEditTrack } from './ArtistAdmin';
import { confirm } from './ConfirmSheet';
import { useColors } from '../theme';
import { SheetAction, SheetHeader, SheetScrollView } from './ActionSheet';
import { PlaylistPicker } from './PlaylistPicker';
import { openShare } from './ShareSheet';
import { Text } from './Text';
import { t } from '@/i18n';

export type TrackActionContext = {
  /** Present when opened from a playlist: enables "Remove from this playlist". */
  playlist?: { id: string; index: number };
  /** Hide navigation shortcuts when already on that screen. */
  hideAlbum?: boolean;
  hideArtist?: boolean;
  /** Called before navigating away (e.g. to dismiss a modal). */
  beforeNavigate?: () => void;
  /** Wide layout: open as a context menu at this point (right-click). */
  anchor?: SheetAnchor;
  /** Starts selecting songs with this one selected (TrackRow passes it when its list can be selected from): adds "Select". */
  select?: () => void;
  /** Entries of the screen that opened it, shown first (the player's "Player style"). */
  extra?: ReactNode;
};

/** Open the long-press / "more" action sheet for a track. */
export function openTrackActions(track: AppTrack, context: TrackActionContext = {}) {
  showSheet(<TrackActions track={track} context={context} />, { anchor: context.anchor });
}

/** Stable `onMore` handler for TrackRow when no extra context is needed. */
export function onTrackMore(track: AppTrack, _index?: number, anchor?: SheetAnchor, select?: () => void) {
  openTrackActions(track, { anchor, select });
}

function TrackActions({ track, context }: { track: AppTrack; context: TrackActionContext }) {
  const colors = useColors();
  const liked = useIsLiked(track.key);
  const { adminMode, adminToken } = useSettings();
  const admin = adminMode && !!adminToken;
  const download = useDownloadState(track.key);
  const { playlist } = context;
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const go = (fn: () => void) => {
    context.beforeNavigate?.();
    fn();
  };

  return (
    <View>
      <SheetHeader
        title={track.title}
        subtitle={`${track.artist} · ${track.album}`}
        artworkUri={track.artworkUri}
        artworkLabel={track.album || track.title}
      />
      {/* With a screen's own entries the list can pass a short phone's sheet: it scrolls. */}
      <SheetScrollView style={{ maxHeight: height * 0.86 - 112 - insets.bottom }}>
      {context.extra}
      <SheetAction
        icon="play-forward-outline"
        label={t('Play next')}
        onPress={() => {
          player.playNext([track]);
          showToast(t('Playing next'));
        }}
      />
      <SheetAction
        icon="list-outline"
        label={t('Add to queue')}
        onPress={() => {
          player.addToQueue([track]);
          showToast(t('Added to queue'));
        }}
      />
      <SheetAction icon="radio-outline" label={t('Start radio')} onPress={() => player.playTracks([track], 0, { radio: true })} />
      <SheetAction icon="add-circle-outline" label={t('Add to playlist')} keepOpen onPress={() => showSheet(<PlaylistPicker tracks={[track]} />)} />
      {track.origin === 'remote' ? (
        <SheetAction
          icon="share-outline"
          label={t('Share')}
          keepOpen
          onPress={() =>
            openShare({ target: { kind: 'track', id: track.id }, title: track.title, subtitle: track.artist, artworkUri: track.artworkUri })
          }
        />
      ) : null}
      <SheetAction
        icon={liked ? 'heart' : 'heart-outline'}
        iconColor={liked ? colors.accentText : undefined}
        label={liked ? t('Remove from Liked') : t('Like')}
        onPress={() => void attempt(toggleLike(track), liked ? t('Removed from Liked') : t('Added to Liked'))}
      />
      {fileStorageSupported && track.origin === 'remote' ? <DownloadAction track={track} status={download.status} progress={download.progress} /> : null}
      {playlist ? (
        <SheetAction
          icon="remove-circle-outline"
          label={t('Remove from this playlist')}
          onPress={() => void removeFromPlaylistWithUndo(playlist.id, playlist.index, track)}
        />
      ) : null}
      {context.select ? <SheetAction icon="checkmark-circle" label={t('Select')} onPress={context.select} /> : null}
      {!context.hideAlbum && track.album ? (
        <SheetAction icon="disc-outline" label={t('Go to album')} onPress={() => go(() => nav.album(track.albumId, track.origin))} />
      ) : null}
      {!context.hideArtist ? (
        <SheetAction icon="person-outline" label={t('Go to artist')} onPress={() => go(() => nav.artist(track.artistId, track.origin))} />
      ) : null}
      {admin && track.origin === 'local' ? (
        <SheetAction
          icon="cloud-upload-outline"
          label={t('Upload to server')}
          onPress={() => {
            uploadLocalTracks([track]);
            showToast(t('Uploading to server'));
          }}
        />
      ) : null}
      {admin && track.origin === 'remote' ? (
        <SheetAction icon="pencil-outline" label={t('Edit info')} keepOpen onPress={() => openEditTrack(track)} />
      ) : null}
      {admin && track.origin === 'remote' ? (
        <SheetAction icon="trash-outline" label={t('Delete from server')} destructive onPress={() => confirmDeleteFromServer(track)} />
      ) : null}
      {track.origin === 'local' ? (
        <SheetAction icon="trash-outline" label={t('Delete from device')} destructive onPress={() => confirmDeleteLocal(track)} />
      ) : null}
      </SheetScrollView>
    </View>
  );
}

function confirmDeleteFromServer(track: AppTrack) {
  confirm({
    title: t('Delete from server?'),
    message: t('“{title}” will be deleted from the server’s music folder for everyone.', { title: track.title }),
    confirmLabel: t('Delete'),
    destructive: true,
    onConfirm: () => void attempt(deleteFromServer(track), t('Deleted from server')),
  });
}

function DownloadAction({ track, status, progress }: { track: AppTrack; status: DownloadStatus; progress: number }) {
  const colors = useColors();
  if (status === 'done') {
    return <SheetAction icon="trash-outline" label={t('Remove download')} onPress={() => void attempt(removeDownload(track.key), t('Download removed'))} />;
  }
  if (status === 'queued' || status === 'downloading') {
    return (
      <SheetAction
        icon="close-circle-outline"
        label={t('Cancel download')}
        onPress={() => cancelDownload(track.key)}
        trailing={
          <Text variant="mono" color={colors.accentText}>
            {Math.round(progress * 100)}%
          </Text>
        }
      />
    );
  }
  return (
    <SheetAction
      icon="arrow-down-circle-outline"
      label={status === 'error' ? t('Retry download') : t('Download')}
      onPress={() => {
        downloadTracks([track]);
        showToast(t('Downloading'));
      }}
    />
  );
}
