import { player, usePlaylist, useServerPlaylist, type AppTrack } from '@/core';

import { showToast } from '../overlay';
import { SheetAction } from './ActionSheet';

/** "Play next" and "Add to queue" for a whole album or playlist, in its order. */
export function QueueActions({ tracks }: { tracks: AppTrack[] }) {
  if (!tracks.length) return null;
  return (
    <>
      <SheetAction
        icon="play-forward-outline"
        label="Play next"
        onPress={() => {
          player.playNext(tracks);
          showToast('Playing next');
        }}
      />
      <SheetAction
        icon="list-outline"
        label="Add to queue"
        onPress={() => {
          player.addToQueue(tracks);
          showToast('Added to queue');
        }}
      />
    </>
  );
}

export function PlaylistQueueActions({ id }: { id: string }) {
  return <QueueActions tracks={usePlaylist(id).tracks} />;
}

export function ServerPlaylistQueueActions({ id }: { id: string }) {
  return <QueueActions tracks={useServerPlaylist(id).tracks} />;
}
