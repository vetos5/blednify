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
import { t } from '@/i18n';

// What the bars do with the selected songs. Each action leaves selection mode and says what it did in one toast.

const songs = (n: number) => plural(n, 'song');

export function playSelectionNext(tracks: readonly AppTrack[]) {
  if (!tracks.length) return;
  player.playNext([...tracks]);
  exitSelection();
  showToast(tracks.length === 1 ? t('Playing next') : `${songs(tracks.length)} will play next`);
}

export function queueSelection(tracks: readonly AppTrack[]) {
  if (!tracks.length) return;
  player.addToQueue([...tracks]);
  exitSelection();
  showToast(tracks.length === 1 ? t('Added to queue') : `Added ${songs(tracks.length)} to queue`);
}

export async function likeSelection(tracks: readonly AppTrack[], like: boolean) {
  const done = await attempt(
    setTracksLiked(tracks, like).then(() => true),
    like ? `Liked ${songs(tracks.length)}` : `Removed ${songs(tracks.length)} from Liked`,
  );
  if (done) exitSelection();
}

export function downloadSelection(tracks: readonly AppTrack[]) {
  if (!tracks.length) return;
  downloadTracks([...tracks]);
  exitSelection();
  showToast(`Downloading ${songs(tracks.length)}`);
}

export function uploadSelection(tracks: readonly AppTrack[]) {
  const n = uploadLocalTracks([...tracks]);
  exitSelection();
  showToast(n ? `Uploading ${songs(n)} to server` : t('Nothing to upload'));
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
  await eachSong(tracks, (t) => removeDownload(t.key), `Removed ${plural(tracks.length, 'download')}`);
}

export function confirmDeleteLocalSelection(tracks: readonly AppTrack[]) {
  confirm({
    title: `Delete ${songs(tracks.length)} from device?`,
    message: tracks.length === 1 ? `“${tracks[0]!.title}” will be removed from this phone.` : t('These songs will be removed from this phone.'),
    confirmLabel: t('Delete'),
    destructive: true,
    onConfirm: () => void eachSong(tracks, (t) => deleteLocalTrack(t.key), `Deleted ${songs(tracks.length)} from device`),
  });
}

export function confirmDeleteServerSelection(tracks: readonly AppTrack[]) {
  confirm({
    title: `Delete ${songs(tracks.length)} from server?`,
    message:
      tracks.length === 1
        ? `“${tracks[0]!.title}” will be deleted from the server’s music folder for everyone.`
        : t('These songs will be deleted from the server’s music folder for everyone.'),
    confirmLabel: t('Delete'),
    destructive: true,
    onConfirm: () => void eachSong(tracks, (t) => deleteFromServer(t), `Deleted ${songs(tracks.length)} from server`),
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
  showToast(`Removed ${songs(removed.length)} from playlist`, 'success', {
    label: t('Undo'),
    onPress: () => void attempt(insertManyIntoPlaylist(playlistId, removed)),
  });
}
