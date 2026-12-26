import {
  deleteFromServer,
  deleteLocalTrack,
  downloadTracks,
  insertManyIntoPlaylist,
  player,
  removeDownload,
  removeManyFromPlaylist,
  setTracksLiked,
  uploadLocalTracks,
  type AppTrack,
} from '@/core';

import { attempt, errorMessage } from './actions';
import { confirm } from './components/ConfirmSheet';
import { plural } from './format';
import { haptics } from './haptics';
import { showToast } from './overlay';
import { currentSelection, exitSelection } from './selection';
import { batchOutcome, selectedPositions } from './selection-pure';
import { t, tn } from '@/i18n';

// What the bars do with the selected songs. Each action leaves selection mode and says what it did in one toast.


export function playSelectionNext(tracks: readonly AppTrack[]) {
  if (!tracks.length) return;
  player.playNext([...tracks]);
  exitSelection();
  showToast(tracks.length === 1 ? t('Playing next') : tn('{count} song will play next', '{count} songs will play next', tracks.length));
}

export function queueSelection(tracks: readonly AppTrack[]) {
  if (!tracks.length) return;
  player.addToQueue([...tracks]);
  exitSelection();
  showToast(tracks.length === 1 ? t('Added to queue') : tn('Added {count} song to queue', 'Added {count} songs to queue', tracks.length));
}

export async function likeSelection(tracks: readonly AppTrack[], like: boolean) {
  const done = await attempt(
    setTracksLiked(tracks, like).then(() => true),
    like ? tn('Liked {count} song', 'Liked {count} songs', tracks.length) : tn('Removed {count} song from Liked', 'Removed {count} songs from Liked', tracks.length),
  );
  if (done) exitSelection();
}

export function downloadSelection(tracks: readonly AppTrack[]) {
  if (!tracks.length) return;
  downloadTracks([...tracks]);
  exitSelection();
  showToast(tn('Downloading {count} song', 'Downloading {count} songs', tracks.length));
}

export function uploadSelection(tracks: readonly AppTrack[]) {
  const n = uploadLocalTracks([...tracks]);
  exitSelection();
  showToast(n ? tn('Uploading {count} song to server', 'Uploading {count} songs to server', n) : t('Nothing to upload'));
}

/** Runs `step` for each song in turn, stopping at the first failure; says how far it got when it did not finish. */
async function eachSong(tracks: readonly AppTrack[], step: (t: AppTrack) => Promise<void>, doneText: string) {
  let done = 0;
  let failure: unknown;
  for (const t of tracks) {
    try {
      await step(t);
      done++;
    } catch (e) {
      failure = e;
      break;
    }
  }
  const out = batchOutcome(done, tracks.length, doneText);
  if (out.ok) {
    haptics.success();
    showToast(out.text, 'success');
  } else {
    haptics.warn();
    showToast({ title: out.text, detail: errorMessage(failure) }, 'error');
  }
  // What was changed is gone from the list either way; the rest stays selected for another try.
  if (out.ok) exitSelection();
}

export async function removeDownloadsOfSelection(tracks: readonly AppTrack[]) {
  await eachSong(tracks, (t) => removeDownload(t.key), tn('Removed {count} download', 'Removed {count} downloads', tracks.length));
}

export function confirmDeleteLocalSelection(tracks: readonly AppTrack[]) {
  confirm({
    title: tn('Delete {count} song from device?', 'Delete {count} songs from device?', tracks.length),
    message: tracks.length === 1 ? t('“{title}” will be removed from this phone.', { title: tracks[0]!.title }) : t('These songs will be removed from this phone.'),
    confirmLabel: t('Delete'),
    destructive: true,
    onConfirm: () => void eachSong(tracks, (t) => deleteLocalTrack(t.key), tn('Deleted {count} song from device', 'Deleted {count} songs from device', tracks.length)),
  });
}

export function confirmDeleteServerSelection(tracks: readonly AppTrack[]) {
  confirm({
    title: tn('Delete {count} song from server?', 'Delete {count} songs from server?', tracks.length),
    message:
      tracks.length === 1
        ? t('“{title}” will be deleted from the server’s music folder for everyone.', { title: tracks[0]!.title })
        : t('These songs will be deleted from the server’s music folder for everyone.'),
    confirmLabel: t('Delete'),
    destructive: true,
    onConfirm: () => void eachSong(tracks, (t) => deleteFromServer(t), tn('Deleted {count} song from server', 'Deleted {count} songs from server', tracks.length)),
  });
}

/** Takes the selected songs out of the user's own playlist, with one Undo for all of them. */
export async function removeSelectionFromPlaylist() {
  const sel = currentSelection();
  const playlistId = sel?.list.playlistId;
  if (!sel || !playlistId) return;
  const indices = selectedPositions(sel.list.tracks, new Set(sel.tracks.map((t) => t.key)));
  const removed = indices.map((index) => ({ index, track: sel.list.tracks[index]! }));
  try {
    await removeManyFromPlaylist(playlistId, indices);
  } catch (e) {
    haptics.warn();
    showToast(errorMessage(e), 'error');
    return;
  }
  exitSelection();
  showToast(tn('Removed {count} song from playlist', 'Removed {count} songs from playlist', removed.length), 'success', {
    label: t('Undo'),
    onPress: () => void attempt(insertManyIntoPlaylist(playlistId, removed)),
  });
}
