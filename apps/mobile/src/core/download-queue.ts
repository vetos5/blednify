/**
 * Pure transforms of the download queue (items by key + order), so their edge cases are unit-tested
 * (test/download-queue.test.ts). No native or React imports.
 */

/** The part of a queued download these transforms read and write. */
export type QueuedItem<T extends { key: string; id: string }> = { track: T; status: 'queued' | 'downloading' | 'error' };

/**
 * Follows songs the server moved (old key -> new key): waiting and failed items switch to the new id and start over
 * as queued, keeping their place. A running transfer keeps its old key (it finishes or fails under it; the next
 * prune moves it). A move onto a song already queued or downloaded drops the old item instead of queueing it twice.
 * `dropped`: old keys that left the queue (their retry timers are cleared). Null when nothing moved.
 */
export function renameInQueue<T extends { key: string; id: string }, I extends QueuedItem<T>>(
  items: Readonly<Record<string, I>>,
  order: readonly string[],
  moves: ReadonlyMap<string, string>,
  isDownloaded: (key: string) => boolean,
  fresh: (track: T) => I,
): { items: Record<string, I>; order: string[]; dropped: string[] } | null {
  const nextItems = { ...items };
  const nextOrder: string[] = [];
  const dropped: string[] = [];
  for (const k of order) {
    const to = moves.get(k);
    const it = items[k];
    if (!to || it.status === 'downloading') {
      nextOrder.push(k);
      continue;
    }
    dropped.push(k);
    delete nextItems[k];
    if (nextItems[to] || isDownloaded(to)) continue;
    nextItems[to] = fresh({ ...it.track, key: to, id: to.slice(2) });
    nextOrder.push(to);
  }
  return dropped.length ? { items: nextItems, order: nextOrder, dropped } : null;
}

/** Free space automatic downloads never eat into, so the phone keeps room for photos, updates and the rest. */
export const AUTO_DOWNLOAD_FLOOR_BYTES = 1024 * 1024 * 1024;
/** A song of unknown size counts as this much (a typical 4 minute file). */
const UNKNOWN_SIZE_BYTES = 8 * 1024 * 1024;

/**
 * The songs of `tracks` (in order) that fit into `freeBytes` while leaving `floorBytes` free. Stops at the first one
 * that doesn't fit, so the rest wait for the next sync once space is back. `freeBytes` null (unknown) allows all.
 */
export function fitToFreeSpace<T extends { sizeBytes: number }>(tracks: readonly T[], freeBytes: number | null, floorBytes = AUTO_DOWNLOAD_FLOOR_BYTES): T[] {
  if (freeBytes === null) return tracks.slice();
  let budget = freeBytes - floorBytes;
  const out: T[] = [];
  for (const t of tracks) {
    const size = t.sizeBytes > 0 ? t.sizeBytes : UNKNOWN_SIZE_BYTES;
    if (size > budget) break;
    budget -= size;
    out.push(t);
  }
  return out;
}

// --- Planners used by core/downloads.ts (state in, state out; the store, timers and I/O stay there) ----------------------

/** What the queue keeps besides the track: how a failed transfer ended and whether retrying can help. */
export type QueueItemState = {
  error?: string;
  attempts?: number;
  /** An automatic retry is scheduled. */
  retrying?: boolean;
  /** Retrying can't fix it (song gone from the server, token refused): only the user retries. */
  permanent?: boolean;
  /** The server refused the access token. */
  auth?: boolean;
};
type Item<T extends { key: string; id: string }> = QueuedItem<T> & QueueItemState;

/** Automatic retries of a failed transfer (connection dropped, server restarting): the wait before each one. */
export const RETRY_DELAYS_MS = [5_000, 30_000, 120_000] as const;

/** Wait before automatic retry number `attempts` (1 = after the first failure); undefined when it isn't retried. */
export const retryDelay = (attempts: number, permanent: boolean): number | undefined => (permanent ? undefined : RETRY_DELAYS_MS[attempts - 1]);

/** Whether downloads may run on this connection: never offline, and on an unmetered one only when Wi-Fi-only is on. */
export const networkAllows = (isConnected: boolean | undefined, unmetered: boolean, wifiOnly: boolean): boolean =>
  isConnected !== false && (!wifiOnly || unmetered);

/**
 * Queues remote tracks that aren't downloaded. A track already waiting or running is left alone; a failed one starts
 * over (its retry timer is in `restarted`, to clear). Null when nothing changed.
 */
export function planEnqueue<T extends { key: string; id: string; origin: string; network?: unknown }, I extends Item<T>>(
  items: Readonly<Record<string, I>>,
  order: readonly string[],
  tracks: readonly T[],
  isDownloaded: (key: string) => boolean,
  fresh: (track: T) => I,
): { items: Record<string, I>; order: string[]; restarted: string[] } | null {
  const nextItems = { ...items };
  const nextOrder = order.slice();
  const restarted: string[] = [];
  let changed = false;
  for (const t of tracks) {
    if ((t.origin !== 'remote' && !t.network) || isDownloaded(t.key)) continue;
    const existing = nextItems[t.key];
    if (existing && existing.status !== 'error') continue;
    if (existing) restarted.push(t.key);
    nextItems[t.key] = fresh(t);
    if (!existing) nextOrder.push(t.key);
    changed = true;
  }
  return changed ? { items: nextItems, order: nextOrder, restarted } : null;
}

/** The tracks `planEnqueue` would add as new: remote, not downloaded, and unknown to the queue in any state (failed ones too). */
export const missingFrom = <T extends { key: string; origin: string; network?: unknown }>(
  tracks: readonly T[],
  isDownloaded: (key: string) => boolean,
  inQueue: (key: string) => boolean,
): T[] => tracks.filter((t) => (t.origin === 'remote' || t.network) && !isDownloaded(t.key) && !inQueue(t.key));

/** Failed items `which` accepts go back to queued with a fresh round of retries. Null when there are none. */
export function requeueFailedItems<T extends { key: string; id: string }, I extends Item<T>>(
  items: Readonly<Record<string, I>>,
  which: (it: I) => boolean,
): { items: Record<string, I>; keys: string[] } | null {
  const keys = Object.keys(items).filter((k) => items[k]!.status === 'error' && which(items[k]!));
  if (!keys.length) return null;
  const next = { ...items };
  for (const k of keys) next[k] = { ...items[k]!, status: 'queued', error: undefined, attempts: 0, retrying: false, permanent: false, auth: false };
  return { items: next, keys };
}

/** A failed row restored from the saved queue (always permanent: only the user retries it). */
export function restoreFailedItems<T extends { key: string; id: string }, I extends Item<T>>(
  items: Readonly<Record<string, I>>,
  order: readonly string[],
  failed: readonly { track: T; error?: string; auth?: boolean }[],
  isDownloaded: (key: string) => boolean,
): { items: Record<string, I>; order: string[] } | null {
  const nextItems = { ...items };
  const nextOrder = order.slice();
  for (const { track, error, auth } of failed) {
    if (isDownloaded(track.key) || nextItems[track.key]) continue;
    nextItems[track.key] = { track, status: 'error', error: error ?? 'Failed', permanent: true, auth } as I;
    nextOrder.push(track.key);
  }
  return nextOrder.length !== order.length ? { items: nextItems, order: nextOrder } : null;
}

/** One saved queue row. A waiting item is just its serialized track; a failed one also says how it failed. */
export type PersistedItem = { track: string; error?: string; permanent?: boolean; auth?: boolean };

/** The queue as saved: waiting and running items as bare tracks, failed items with their error, in queue order. */
export function serializeQueue<T extends { key: string; id: string }>(
  items: Readonly<Record<string, Item<T>>>,
  order: readonly string[],
  serializeTrack: (t: T) => string,
): PersistedItem[] {
  return order.map((k) => {
    const it = items[k]!;
    if (it.status !== 'error') return { track: serializeTrack(it.track) };
    return {
      track: serializeTrack(it.track),
      error: it.error ?? 'Failed',
      ...(it.permanent ? { permanent: true } : {}),
      ...(it.auth ? { auth: true } : {}),
    };
  });
}

/**
 * Reads the saved queue (v1 was a list of serialized tracks, v2 also holds failed rows). `retry`: songs to queue
 * again with a fresh round of retries; `failed`: permanent failures, restored as rows the user can retry or dismiss.
 * Rows whose track can't be read are dropped. Throws on text that isn't JSON (the caller discards the saved queue).
 */
export function parseSavedQueue<T>(raw: string, parseTrack: (s: string) => T | null): { retry: T[]; failed: { track: T; error?: string; auth: boolean }[] } {
  const saved = (JSON.parse(raw) as (string | PersistedItem)[]).map((p): PersistedItem => (typeof p === 'string' ? { track: p } : p));
  const parsed = saved.flatMap((p) => {
    const t = parseTrack(p.track);
    return t ? [{ p, t }] : [];
  });
  const refused = (p: PersistedItem) => p.auth ?? p.error === 'The server refused the access token'; // saved before `auth`
  return {
    retry: parsed.filter((x) => !x.p.permanent).map((x) => x.t),
    failed: parsed.filter((x) => x.p.permanent).map((x) => ({ track: x.t, error: x.p.error, auth: refused(x.p) })),
  };
}

/**
 * What "Download liked songs" queues: the liked server songs that are neither downloaded nor in the queue (those don't
 * count against the budget), as many as fit into `freeBytes` while leaving the free-space floor. See `fitToFreeSpace`.
 */
export function planLikedDownloads<T extends { key: string; sizeBytes: number; origin: string }>(
  likes: readonly T[],
  freeBytes: number | null,
  isHandled: (key: string) => boolean,
): T[] {
  return fitToFreeSpace(
    likes.filter((t) => t.origin === 'remote' && !isHandled(t.key)),
    freeBytes,
  );
}
