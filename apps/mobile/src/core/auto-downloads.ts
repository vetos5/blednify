import { downloadMissing } from './downloads';
import { fetchLikes } from './library';
import { libIndex } from './lib-index';
import { fileStorageSupported } from './platform';
import { settingsStore } from './settings';
import { resolveTrack } from './tracks';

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
  downloadMissing(likes.map((t) => resolveTrack(t)));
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
    .catch((e) => console.warn('[downloads] liked songs failed', e))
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
  libIndex.subscribe((s, prev) => {
    if (s.liked !== prev.liked) void syncLikedDownloads();
  });
  settingsStore.subscribe((s, prev) => {
    if ((s.downloadLiked && !prev.downloadLiked) || s.serverUrl !== prev.serverUrl) void syncLikedDownloads();
  });
}
