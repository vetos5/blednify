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
import { isTv } from '../tv/tv';
import { SheetAction, SheetHeader, SheetScrollView, useSheetListHeight } from './ActionSheet';
import { PlaylistPicker } from './PlaylistPicker';
import { openShare } from './ShareSheet';
import { Text } from './Text';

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
  /** Entries of the screen that opened it, shown first; in a player's menu, after the song's own. */
  extra?: ReactNode;
  /**
   * Opened from a player, for the song it plays: no Play next, Add to queue or Like (the heart is on screen).
   * `playlist` and `download`: that player has the button too, so the menu leaves it out.
   */
  nowPlaying?: { playlist?: boolean; download?: boolean };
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
  const { playlist, nowPlaying } = context;
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const listHeight = useSheetListHeight(height * 0.86 - 112 - insets.bottom);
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
      <SheetScrollView style={{ maxHeight: listHeight }}>
      {nowPlaying ? null : context.extra}
      {nowPlaying ? null : (
      <>
      <SheetAction
        icon="play-forward-outline"
        label="Play next"
        onPress={() => {
          player.playNext([track]);
          showToast('Playing next');
        }}
      />
      <SheetAction
        icon="list-outline"
        label="Add to queue"
        onPress={() => {
          player.addToQueue([track]);
          showToast('Added to queue');
        }}
      />
      </>
      )}
      <SheetAction icon="radio-outline" label="Start radio" onPress={() => player.playTracks([track], 0, { radio: true })} />
      {nowPlaying?.playlist ? null : (
        <SheetAction icon="add-circle-outline" label="Add to playlist" keepOpen onPress={() => showSheet(<PlaylistPicker tracks={[track]} />)} />
      )}
      {track.origin === 'remote' && !isTv ? (
        <SheetAction
          icon="share-outline"
          label="Share"
          keepOpen
          onPress={() =>
            openShare({ target: { kind: 'track', id: track.id }, title: track.title, subtitle: track.artist, artworkUri: track.artworkUri })
          }
        />
      ) : null}
      {nowPlaying ? null : <SheetAction
        icon={liked ? 'heart' : 'heart-outline'}
        iconColor={liked ? colors.accentText : undefined}
        label={liked ? 'Remove from Liked' : 'Like'}
        onPress={() => void attempt(toggleLike(track), liked ? 'Removed from Liked' : 'Added to Liked')}
      />}
      {!nowPlaying?.download && fileStorageSupported && (track.origin === 'remote' || track.network) ? <DownloadAction track={track} status={download.status} progress={download.progress} /> : null}
      {playlist ? (
        <SheetAction
          icon="remove-circle-outline"
          label="Remove from this playlist"
          onPress={() => void removeFromPlaylistWithUndo(playlist.id, playlist.index, track)}
        />
      ) : null}
      {context.select ? <SheetAction icon="checkmark-circle" label="Select" onPress={context.select} /> : null}
      {!context.hideAlbum && track.album ? (
        <SheetAction icon="disc-outline" label="Go to album" onPress={() => go(() => nav.album(track.albumId, track.origin))} />
      ) : null}
      {!context.hideArtist ? (
        <SheetAction icon="person-outline" label="Go to artist" onPress={() => go(() => nav.artist(track.artistId, track.origin))} />
      ) : null}
      {nowPlaying ? context.extra : null}
      {admin && track.origin === 'local' && !track.network ? (
        <SheetAction
          icon="cloud-upload-outline"
          label="Upload to server"
          onPress={() => {
            uploadLocalTracks([track]);
            showToast('Uploading to server');
          }}
        />
      ) : null}
      {admin && track.origin === 'remote' ? (
        <SheetAction icon="pencil-outline" label="Edit info" keepOpen onPress={() => openEditTrack(track)} />
      ) : null}
      {admin && track.origin === 'remote' ? (
        <SheetAction icon="trash-outline" label="Delete from server" destructive onPress={() => confirmDeleteFromServer(track)} />
      ) : null}
      {track.origin === 'local' && !track.network ? (
        <SheetAction icon="trash-outline" label="Delete from device" destructive onPress={() => confirmDeleteLocal(track)} />
      ) : null}
      </SheetScrollView>
    </View>
  );
}

function confirmDeleteFromServer(track: AppTrack) {
  confirm({
    title: 'Delete from server?',
    message: `“${track.title}” will be deleted from the server’s music folder for everyone.`,
    confirmLabel: 'Delete',
    destructive: true,
    onConfirm: () => void attempt(deleteFromServer(track), 'Deleted from server'),
  });
}

function DownloadAction({ track, status, progress }: { track: AppTrack; status: DownloadStatus; progress: number }) {
  const colors = useColors();
  if (status === 'done') {
    return <SheetAction icon="trash-outline" label="Remove download" onPress={() => void attempt(removeDownload(track.key), 'Download removed')} />;
  }
  if (status === 'queued' || status === 'downloading') {
    return (
      <SheetAction
        icon="close-circle-outline"
        label="Cancel download"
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
      label={status === 'error' ? 'Retry download' : 'Download'}
      onPress={() => {
        downloadTracks([track]);
        showToast('Downloading');
      }}
    />
  );
}
