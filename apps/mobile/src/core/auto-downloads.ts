import { Paths } from 'expo-file-system';

import { downloadMissing, isHandled } from './downloads';
import { fitToFreeSpace } from './download-queue';
import { fetchLikes } from './library';
import { fileStorageSupported } from './platform';
import { libKeys, onInvalidate } from './query-client';
import { settingsStore } from './settings';
import { resolveTrack } from './tracks';
import { errorMessage } from './util';

/**
 * "Download liked songs": every liked server song is kept on the phone, so the music you care about plays through a
 * power cut or a dead zone. Unliking keeps the file (it may have been downloaded on purpose); Downloads removes it.
 * The download queue itself handles Wi-Fi-only, retries and a server that is away.
 */

let running: Promise<void> | null = null;
let again = false;

async function syncOnce() {
  if (!fileStorageSupported || !settingsStore.getState().downloadLiked) return;
  const likes = await fetchLikes();
  const tracks = likes.map((t) => resolveTrack(t)).filter((t) => t.origin === 'remote');
  let free: number | null = null;
  try {
    free = Paths.availableDiskSpace;
  } catch {
    // Unknown free space: no guard rather than no download.
  }
  // Keep 1 GB free: a big like list must never fill the phone. What doesn't fit waits for the next sync (the next
  // like, app start or toggle) once space is back. Songs already queued or downloaded don't count against the budget.
  const queued = new Set(tracks.filter((t) => isHandled(t.key)).map((t) => t.key));
  downloadMissing(fitToFreeSpace(tracks.filter((t) => !queued.has(t.key)), free));
}

/** Queues liked songs that aren't downloaded yet (once more after a run already going). */
export function syncLikedDownloads(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await syncOnce();
    } while (again);
  })()
    .catch((e) => console.warn('[downloads] liked songs failed', errorMessage(e)))
    .finally(() => {
      running = null;
    });
  return running;
}

let started = false;

export function startAutoDownloads(): void {
  if (started || !fileStorageSupported) return;
  started = true;
  void syncLikedDownloads();
  // After the write commits (toggleLike and the Subsonic star sync both invalidate the likes once it has), so the
  // new like is in the table when `fetchLikes` reads it.
  onInvalidate((keys) => {
    if (keys.some((k) => k[0] === libKeys.likes[0] && k[1] === libKeys.likes[1])) void syncLikedDownloads();
  });
  // Not on a server change: likes aren't tied to a server, so the old server's songs would all fail to download.
  settingsStore.subscribe((s, prev) => {
    if (s.downloadLiked && !prev.downloadLiked) void syncLikedDownloads();
  });
}
