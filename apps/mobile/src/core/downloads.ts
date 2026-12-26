import { serverConnectionFailed, serverFetch, serverRequestUrl } from './server-route';
import { File } from 'expo-file-system';
import { addNetworkStateListener, getNetworkStateAsync, NetworkStateType, type NetworkState } from 'expo-network';
import { useMemo } from 'react';
import { AppState } from 'react-native';
import { create, useStore } from 'zustand';

import { sizedArtworkUrl, trackArtworkUrl, trackStreamUrl } from './api';
import { getDb, writeTx } from './db';
import { libIndex, setDownload, setDownloads, type DownloadEntry } from './lib-index';
import { classifyDownloadError, errorBodyMessage } from './download-errors';
import { downloadFileProblem } from './download-integrity';
import { downloadStem } from './download-names';
import {
  missingFrom,
  networkAllows,
  parseSavedQueue,
  planEnqueue,
  renameInQueue,
  requeueFailedItems,
  restoreFailedItems,
  retryDelay,
  serializeQueue,
} from './download-queue';
import { DIRS, deleteQuietly, ensureDir, fileAt } from './paths';
import { networkStreamUrl } from './sources/runtime';
import { authHeadersFor } from './auth';
import { currentDownloadKbps } from './stream-quality';
import { encodeServed, servedFromAnswer, type Served } from './stream-quality-pure';
import { refreshQueueTracks } from './player/engine';
import { invalidate, libKeys } from './query-client';
import { getServerBase, kv, settingsStore } from './settings';
import { parseTrack, serializeTrack } from './tracks';
import { containsUrlSecret } from './url-secrets';
import type { AppTrack, DownloadStatus } from './types';
import { errorMessage, extForMime } from './util';

const CONCURRENCY = 2;
const PROGRESS_THROTTLE_MS = 250;
/** v1: serialized tracks still to download; v2 also keeps failed ones (with their error) across launches. */
const QUEUE_KEY_V1 = 'downloads.queue.v1';
const QUEUE_KEY = 'downloads.queue.v2';
const MISSING_CHECK_CHUNK = 50;
const PERSIST_DEBOUNCE_MS = 1000;
const COMPLETION_BATCH_MS = 400;

type Item = {
  track: AppTrack;
  status: Exclude<DownloadStatus, 'none' | 'done'>;
  error?: string;
  attempts?: number;
  /** An automatic retry is scheduled: the row says so instead of asking the user to tap retry. */
  retrying?: boolean;
  /** Failed in a way retrying can't fix (song gone from the server, token refused): only the user retries it. */
  permanent?: boolean;
  /** The server refused the access token: retried once the server URL or token changes. */
  auth?: boolean;
};
type DlState = { items: Record<string, Item>; order: string[] };

const dlStore = create<DlState>(() => ({ items: {}, order: [] }));
/** Live progress (0..1) of running transfers only, keyed by track. Ticks never touch `dlStore`. */
const progressStore = create<{ p: Record<string, number> }>(() => ({ p: {} }));

function setProgress(key: string, value: number | null) {
  const { p } = progressStore.getState();
  if (value === null) {
    if (!(key in p)) return;
    const { [key]: _gone, ...rest } = p;
    progressStore.setState({ p: rest });
  } else if (p[key] !== value) progressStore.setState({ p: { ...p, [key]: value } });
}

const controllers = new Map<string, { ctrl: AbortController; requeue: boolean }>();
/** In-flight `run` per key, so `removeDownload` can wait for a cancelled run to finish cleaning up. */
const runs = new Map<string, Promise<void>>();
let running = 0;

// --- State helpers ---------------------------------------------------------------------------

function patch(key: string, p: Partial<Item>) {
  const { items } = dlStore.getState();
  const it = items[key];
  if (!it) return;
  dlStore.setState({ items: { ...items, [key]: { ...it, ...p } } });
}

/** Removes finished/cancelled keys from the queue in one store update. */
function dropMany(keys: string[]) {
  const { items, order } = dlStore.getState();
  const gone = new Set(keys.filter((k) => items[k]));
  for (const k of keys) setProgress(k, null);
  if (!gone.size) return;
  const rest = { ...items };
  for (const k of gone) delete rest[k];
  dlStore.setState({ items: rest, order: order.filter((k) => !gone.has(k)) });
  persistQueue();
}

function drop(key: string) {
  dropMany([key]);
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;

/** Debounced: serialising the whole queue on every change is costly with hundreds of tracks. */
function persistQueue() {
  persistTimer ??= setTimeout(flushQueue, PERSIST_DEBOUNCE_MS);
}

function flushQueue() {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = null;
  const { items, order } = dlStore.getState();
  // Failed items are kept too: they come back as failed rows (retried automatically) instead of vanishing.
  const pending = serializeQueue(items, order, serializeTrack);
  kv.set(QUEUE_KEY, JSON.stringify(pending));
}

const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();

/**
 * Puts failed items back in the queue. `byUser`: the user asked, so permanent failures (song gone, token refused)
 * get another go too; on network regain they are left alone, since a new network can't fix them.
 */
export function retryFailedDownloads(byUser = true): void {
  requeueFailed((it) => byUser || !it.permanent);
}

/** Failed items `which` accepts go back in the queue with a fresh round of retries. */
function requeueFailed(which: (it: Item) => boolean): void {
  const next = requeueFailedItems<AppTrack, Item>(dlStore.getState().items, which);
  if (!next) return;
  for (const k of next.keys) {
    clearTimeout(retryTimers.get(k));
    retryTimers.delete(k);
  }
  dlStore.setState({ items: next.items });
  persistQueue();
  void pump();
}

AppState.addEventListener('change', (state) => {
  if (state !== 'active') {
    flushCompletions();
    if (persistTimer) flushQueue();
  }
});

// --- Completion batching ---------------------------------------------------------------------

const completed = new Map<string, DownloadEntry>();
let completionTimer: ReturnType<typeof setTimeout> | null = null;

/** Finished downloads are applied together, so a burst re-renders lists once, not once per track. */
function completeDownload(key: string, entry: DownloadEntry) {
  completed.set(key, entry);
  completionTimer ??= setTimeout(flushCompletions, COMPLETION_BATCH_MS);
}

function flushCompletions() {
  if (completionTimer) clearTimeout(completionTimer);
  completionTimer = null;
  if (!completed.size) return;
  const batch = [...completed];
  completed.clear();
  setDownloads(batch);
  dropMany(batch.map(([k]) => k));
  refreshQueueTracks();
  invalidate(libKeys.all);
}

// --- Network policy --------------------------------------------------------------------------

const UNMETERED = new Set<NetworkStateType | undefined>([NetworkStateType.WIFI, NetworkStateType.ETHERNET]);

function allowedOn(net: NetworkState): boolean {
  return networkAllows(net.isConnected, UNMETERED.has(net.type), settingsStore.getState().downloadOnWifiOnly);
}

let netSub: { remove(): void } | null = null;

/** Stop active transfers and put them back in the queue (they resume when the policy allows). */
function requeueActive() {
  for (const entry of controllers.values()) {
    entry.requeue = true;
    entry.ctrl.abort();
  }
}

let wasAllowed = true;

function applyNetworkPolicy(net: NetworkState) {
  const allowed = allowedOn(net);
  // Back online (or on Wi-Fi again): transfers that failed meanwhile get another go.
  if (allowed && !wasAllowed) retryFailedDownloads(false);
  wasAllowed = allowed;
  if (allowed) void pump();
  else requeueActive();
}

function watchNetwork() {
  netSub ??= addNetworkStateListener(applyNetworkPolicy);
}

// --- Worker ----------------------------------------------------------------------------------

let pumping = false;
let pumpAgain = false;

async function pump(): Promise<void> {
  if (pumping) {
    pumpAgain = true;
    return;
  }
  pumping = true;
  try {
    do {
      pumpAgain = false;
      const { items, order } = dlStore.getState();
      if (running >= CONCURRENCY || !order.some((k) => items[k].status === 'queued')) break;
      const base = getServerBase();
      if (!base && !order.some((k) => items[k].status === 'queued' && items[k].track.network)) break;
      watchNetwork();
      let net: NetworkState;
      try {
        net = await getNetworkStateAsync();
      } catch {
        net = { isConnected: true, type: NetworkStateType.UNKNOWN };
      }
      if (!allowedOn(net)) break;
      while (running < CONCURRENCY) {
        const s = dlStore.getState();
        const key = s.order.find((k) => s.items[k].status === 'queued' && (base || s.items[k].track.network));
        if (!key) break;
        running++;
        const r = run(key).finally(() => {
          runs.delete(key);
          running--;
          void pump();
        });
        runs.set(key, r);
      }
    } while (pumpAgain);
  } finally {
    pumping = false;
  }
}

/**
 * The headers of the stream answer (Blednify's `X-Stream-Quality`, the content type), read without taking the body:
 * the request is dropped once the headers are in. With a converting server this also makes the converted copy, so the
 * download right after it is a plain transfer. null when the server doesn't answer; the download then reports it.
 */
async function probeAnswer(url: string, signal: AbortSignal): Promise<{ quality: string | null; contentType: string | null } | null> {
  const probe = new AbortController();
  const stop = () => probe.abort();
  signal.addEventListener('abort', stop, { once: true });
  // A converting server may queue this behind other conversions; past two minutes the download reports it instead.
  const timer = setTimeout(stop, 120_000);
  try {
    const res = await serverFetch(url, { headers: { ...authHeadersFor(url), Range: 'bytes=0-0' }, signal: probe.signal });
    const answer = { quality: res.headers.get('x-stream-quality'), contentType: res.headers.get('content-type') };
    probe.abort();
    return res.ok ? answer : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
  }
}

async function run(key: string): Promise<void> {
  const item = dlStore.getState().items[key];
  if (!item) return;
  const { track } = item;
  const base = getServerBase();
  const ctrl = new AbortController();
  const handle = { ctrl, requeue: false };
  controllers.set(key, handle);
  patch(key, { status: 'downloading', error: undefined, retrying: false, permanent: false, auth: false });
  setProgress(key, 0);

  const dir = ensureDir(DIRS.music);
  let fileRel = `${DIRS.music}/${downloadStem(track.id)}.${extForMime(track.mimeType)}`;
  const artRel = `${DIRS.music}/${downloadStem(track.id)}.jpg`;
  const part = new File(dir, `${downloadStem(track.id)}.part`);
  let lastTick = 0;
  let destination = '';
  // A network-policy abort (`requeue`) after the audio landed is ignored: finishing is cheaper than refetching.
  const cancelled = () => ctrl.signal.aborted && !handle.requeue;
  const bail = () => {
    if (cancelled()) throw new Error('Download cancelled');
  };

  try {
    // Made at the Download quality in force now; what it comes back as (and so the file's real type) is read from
    // the server's answer first, so the quality shown for the copy on the phone stays true.
    const kbps = track.network ? null : currentDownloadKbps();
    const streamUrl = track.network ? networkStreamUrl(track, false) : trackStreamUrl(base, track.id, kbps, undefined, true);
    if (!streamUrl) throw new Error('Network storage is unavailable');
    let served: Served | null = null;
    if (kbps !== null) {
      const answer = await probeAnswer(streamUrl, ctrl.signal);
      bail();
      served = servedFromAnswer(track, kbps, settingsStore.getState().serverKind, answer);
      const type = answer?.contentType;
      if (served && type) fileRel = `${DIRS.music}/${downloadStem(track.id)}.${extForMime(type)}`;
    }
    destination = serverRequestUrl(streamUrl);
    await File.downloadFileAsync(destination, part, {
      headers: authHeadersFor(streamUrl),
      idempotent: true,
      signal: ctrl.signal,
      onProgress: ({ bytesWritten, totalBytes }) => {
        const now = Date.now();
        if (now - lastTick < PROGRESS_THROTTLE_MS) return;
        lastTick = now;
        // A converted copy is sent chunked (no length): its size is the asked rate times the song's length, near enough for a bar.
        const total = totalBytes > 0 ? totalBytes : kbps !== null && track.durationMs > 0 ? (kbps * 125 * track.durationMs) / 1000 : track.sizeBytes;
        if (total > 0) setProgress(key, Math.min(0.99, bytesWritten / total));
      },
    });
    bail();
    // Subsonic answers refusals with HTTP 200 and a small error body: never commit that as a song.
    const got = part.size ?? 0;
    if (got <= 64 * 1024) {
      const bad = errorBodyMessage(got, track.sizeBytes, await part.text());
      if (bad) throw new Error(bad);
    }
    // An empty answer is not a song (a server that cut the stream short): retried like a dropped connection.
    if (track.network && got !== track.sizeBytes) throw new Error('Network storage download was incomplete');
    if (got === 0) throw new Error('Download came back empty (connection lost)');
    const final = fileAt(fileRel);
    await part.move(final, { overwrite: true });
    bail();

    let art: string | null = null;
    if (track.artworkUri && !track.network) {
      try {
        const artBase = trackArtworkUrl(base, track.id, track.albumId);
        if (!artBase) throw new Error('no cover');
        const artUrl = sizedArtworkUrl(artBase, 512);
        await File.downloadFileAsync(serverRequestUrl(artUrl), fileAt(artRel), {
          headers: authHeadersFor(artUrl),
          idempotent: true,
          signal: ctrl.signal,
        });
        art = artRel;
      } catch (e) {
        deleteQuietly(artRel);
        if (cancelled()) throw e;
        // Otherwise artwork is optional; the remote URL remains the fallback.
      }
    }
    bail();

    const size = final.size || track.sizeBytes;
    await writeTx((db) =>
      db.runAsync(
        `INSERT OR REPLACE INTO downloads (key, track, album_id, artist_id, file, art, size_bytes, completed_at, quality)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        key,
        serializeTrack(track),
        track.albumId,
        track.artistId,
        fileRel,
        art,
        size,
        Date.now(),
        encodeServed(served),
      ),
    );
    if (cancelled()) {
      await writeTx((db) => db.runAsync('DELETE FROM downloads WHERE key = ?', key));
      bail();
    }
    completeDownload(key, { file: fileRel, art, size, served });
  } catch (e) {
    deleteQuietly(`${DIRS.music}/${downloadStem(track.id)}.part`);
    if (cancelled()) {
      // Never committed: drop whatever reached its final location.
      deleteQuietly(fileRel);
      deleteQuietly(artRel);
    }
    if (ctrl.signal.aborted) {
      if (handle.requeue) {
        patch(key, { status: 'queued' });
        setProgress(key, null);
      }
      // Cancelled: the item was already removed by `cancelDownload`.
    } else {
      const attempts = (dlStore.getState().items[key]?.attempts ?? 0) + 1;
      const raw = track.network ? 'Could not download from network storage' : errorMessage(e);
      const { permanent, auth, message } = classifyDownloadError(raw);
      if (!track.network && !permanent && destination) void serverConnectionFailed(destination);
      console.warn(`[downloads] ${track.key} failed: ${raw}`);
      // Most failures are a dropped connection or a server restart: retry a few times with backoff.
      const delay = retryDelay(attempts, permanent);
      patch(key, {
        status: 'error',
        error: message,
        attempts,
        retrying: delay !== undefined,
        permanent,
        auth,
      });
      setProgress(key, null);
      persistQueue();
      if (delay !== undefined) {
        clearTimeout(retryTimers.get(key));
        retryTimers.set(
          key,
          setTimeout(() => {
            retryTimers.delete(key);
            if (dlStore.getState().items[key]?.status !== 'error') return;
            patch(key, { status: 'queued', error: undefined, retrying: false });
            persistQueue();
            void pump();
          }, delay),
        );
      }
    }
  } finally {
    controllers.delete(key);
  }
}

// --- Public API ------------------------------------------------------------------------------

/** Queue remote tracks for offline use. Local and already-downloaded tracks are ignored; failed ones retry. */
export function downloadTracks(tracks: AppTrack[]): void {
  const { downloads } = libIndex.getState();
  const { items, order } = dlStore.getState();
  const next = planEnqueue<AppTrack, Item>(items, order, tracks, (k) => downloads.has(k), (track) => ({ track, status: 'queued' }));
  if (!next) return;
  for (const k of next.restarted) {
    clearTimeout(retryTimers.get(k));
    retryTimers.delete(k);
  }
  dlStore.setState({ items: next.items, order: next.order });
  persistQueue();
  void pump();
}

/** True when the song is already downloaded or in the download queue. */
export function isHandled(key: string): boolean {
  return libIndex.getState().downloads.has(key) || !!dlStore.getState().items[key];
}

/**
 * Queues the remote tracks that are neither downloaded nor known to the queue in any state. Unlike downloadTracks it
 * leaves failed downloads alone, so an automatic caller (core/auto-downloads.ts) never retries them in a loop.
 */
export function downloadMissing(tracks: readonly AppTrack[]): number {
  const { downloads } = libIndex.getState();
  const { items } = dlStore.getState();
  const fresh = missingFrom(tracks, (k) => downloads.has(k), (k) => !!items[k]);
  if (fresh.length) downloadTracks(fresh);
  return fresh.length;
}

function restoreFailed(failed: { track: AppTrack; error?: string; auth?: boolean }[]): void {
  const { downloads } = libIndex.getState();
  const { items, order } = dlStore.getState();
  const next = restoreFailedItems<AppTrack, Item>(items, order, failed, (k) => downloads.has(k));
  if (next) dlStore.setState(next);
}

export function cancelDownload(key: string): void {
  clearTimeout(retryTimers.get(key));
  retryTimers.delete(key);
  const active = controllers.get(key);
  drop(key);
  if (active) {
    active.requeue = false;
    active.ctrl.abort();
  }
}

export async function removeDownload(key: string): Promise<void> {
  const inFlight = runs.get(key);
  cancelDownload(key);
  // A run that was past its transfer may still commit or clean up; settle it before reading the index.
  await inFlight;
  flushCompletions();
  const entry = libIndex.getState().downloads.get(key);
  if (!entry) return;
  await writeTx((db) => db.runAsync('DELETE FROM downloads WHERE key = ?', key));
  setDownload(key, null);
  deleteQuietly(entry.file);
  deleteQuietly(entry.art);
  refreshQueueTracks();
  invalidate(libKeys.all);
}

/** Drops queued and failed downloads of songs removed from the library (deleted from the server). */
export function dropQueuedDownloads(keys: readonly string[]): void {
  for (const k of keys) if (dlStore.getState().items[k]?.status !== 'downloading') cancelDownload(k);
}

/**
 * Follows songs the server moved (old key -> new key): waiting and failed downloads switch to the new id and get a
 * fresh try, instead of asking for the old id (404) forever. A running transfer finishes under its old key; the
 * next prune moves its row.
 */
export function renameQueuedDownloads(moves: ReadonlyMap<string, string>): void {
  const { items, order } = dlStore.getState();
  const { downloads } = libIndex.getState();
  const next = renameInQueue<AppTrack, Item>(items, order, moves, (k) => downloads.has(k), (track) => ({ track, status: 'queued' }));
  if (!next) return;
  for (const k of next.dropped) {
    clearTimeout(retryTimers.get(k));
    retryTimers.delete(k);
  }
  dlStore.setState({ items: next.items, order: next.order });
  persistQueue();
  void pump();
}

/**
 * Clears the failed downloads from the list (they stay songs, not downloads). Rows waiting on an automatic retry
 * aren't failed yet (the screen doesn't count them either) and stay.
 */
export function clearFailedDownloads(): void {
  const { items } = dlStore.getState();
  for (const k of Object.keys(items)) if (items[k].status === 'error' && !items[k].retrying) cancelDownload(k);
}

/** Keys waiting, running or failed in the download queue (prune follows their moves too). */
export function queuedDownloadKeys(): string[] {
  return dlStore.getState().order.slice();
}

/**
 * Restore the queue persisted across launches and drop rows whose files vanished. Failed items get a fresh round
 * of retries, except permanent failures (song gone, token refused): those come back as failed rows the user can
 * retry or dismiss.
 */
export async function resumeDownloads(): Promise<void> {
  const raw = kv.getString(QUEUE_KEY) ?? kv.getString(QUEUE_KEY_V1);
  if (raw) {
    try {
      const { retry, failed } = parseSavedQueue(raw, parseTrack);
      downloadTracks(retry);
      restoreFailed(failed);
      // Saved by an older version with the server login in the songs' URLs: written again without it.
      if (containsUrlSecret(raw)) flushQueue();
    } catch {
      kv.remove(QUEUE_KEY);
    }
    kv.remove(QUEUE_KEY_V1);
  }
  // File checks are synchronous native calls: in chunks, yielding between them, so startup stays responsive.
  // A file that is there but empty or cut short (a crash before the data was flushed) counts as missing too: its row would
  // otherwise list a song that can't play. Such a file is removed, nothing else uses it.
  const entries = [...libIndex.getState().downloads];
  const missing: string[] = [];
  for (let i = 0; i < entries.length; i += MISSING_CHECK_CHUNK) {
    if (i) await new Promise((r) => setTimeout(r, 0));
    for (const [k, e] of entries.slice(i, i + MISSING_CHECK_CHUNK)) {
      const f = fileAt(e.file);
      const problem = downloadFileProblem({ onDisk: f.exists ? (f.size ?? 0) : null, recorded: e.size, converted: !!e.served });
      if (!problem) continue;
      missing.push(k);
      if (problem !== 'missing') deleteQuietly(e.file);
    }
  }
  if (!missing.length) return;
  const db = await getDb();
  for (const key of missing) {
    await db.runAsync('DELETE FROM downloads WHERE key = ?', key);
    setDownload(key, null);
  }
  refreshQueueTracks();
  invalidate(libKeys.all);
}

// Downloads waiting on the Wi-Fi-only policy start as soon as the setting is relaxed.
// Turning Wi-Fi-only on while on mobile data also stops the transfers already running.
settingsStore.subscribe((s, prev) => {
  if (s.downloadOnWifiOnly !== prev.downloadOnWifiOnly && controllers.size)
    void getNetworkStateAsync()
      .then(applyNetworkPolicy)
      .catch(() => undefined);
  else if (s.downloadOnWifiOnly !== prev.downloadOnWifiOnly || s.serverUrl !== prev.serverUrl) void pump();
  // Downloads the server refused the token for get another go once the token or server is changed.
  if (s.accessToken !== prev.accessToken || s.serverUrl !== prev.serverUrl) requeueFailed((it) => it.auth === true);
});

// --- Hooks -----------------------------------------------------------------------------------

/** Progress of one track; only its own row re-renders on a tick. */
export function useDownloadProgress(key: string): number {
  return useStore(progressStore, (s) => s.p[key] ?? 0);
}

export function useDownloadState(key: string): { status: DownloadStatus; progress: number } {
  const done = useStore(libIndex, (s) => s.downloads.has(key));
  const status = useStore(dlStore, (s) => s.items[key]?.status);
  const progress = useStore(progressStore, (s) => s.p[key] ?? 0);
  if (done) return { status: 'done', progress: 1 };
  return { status: status ?? 'none', progress };
}

export type ActiveDownload = { track: AppTrack; status: DownloadStatus; error?: string; retrying: boolean };

export function useDownloads(): {
  active: ActiveDownload[];
  completedCount: number;
  bytesUsed: number;
} {
  const items = useStore(dlStore, (s) => s.items);
  const order = useStore(dlStore, (s) => s.order);
  const downloads = useStore(libIndex, (s) => s.downloads);
  const active = useMemo(
    () =>
      order.map((k) => {
        const it = items[k];
        return { track: it.track, status: it.status, error: it.error, retrying: it.retrying === true };
      }),
    [items, order],
  );
  const bytesUsed = useMemo(() => {
    let n = 0;
    for (const e of downloads.values()) n += e.size;
    return n;
  }, [downloads]);
  return { active, completedCount: downloads.size, bytesUsed };
}
