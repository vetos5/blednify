import { player, SEEK_BLOCKED_MESSAGE } from '@/core';

import { showToast } from './overlay';

/** Seeks the current song from the UI. A converted Navidrome / Jellyfin stream can't be sought: the seek is ignored and the toast says why. */
export function seekPlayer(ms: number): boolean {
  const done = player.seekTo(ms);
  if (!done) showToast(SEEK_BLOCKED_MESSAGE);
  return done;
}
