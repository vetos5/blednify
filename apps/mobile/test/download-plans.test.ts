// The download queue's planners (core/download-queue.ts): enqueue, requeue, restore, the saved format, network policy,
// retry backoff, and what "Download liked songs" queues. core/downloads.ts applies these to its store.
import { describe, expect, test } from 'bun:test';

import {
  AUTO_DOWNLOAD_FLOOR_BYTES,
  missingFrom,
  networkAllows,
  parseSavedQueue,
  planEnqueue,
  planLikedDownloads,
  requeueFailedItems,
  restoreFailedItems,
  retryDelay,
  RETRY_DELAYS_MS,
  serializeQueue,
  type QueuedItem,
  type QueueItemState,
} from '../src/core/download-queue';

type T = { key: string; id: string; origin: 'remote' | 'local'; sizeBytes: number };
type I = QueuedItem<T> & QueueItemState;
const track = (id: string, over: Partial<T> = {}): T => ({ key: `r:${id}`, id, origin: 'remote', sizeBytes: 5_000_000, ...over });
const item = (id: string, status: I['status'] = 'queued', over: QueueItemState = {}): I => ({ track: track(id), status, ...over });
const fresh = (t: T): I => ({ track: t, status: 'queued' });
const queue = (...its: I[]) => ({ items: Object.fromEntries(its.map((i) => [i.track.key, i])), order: its.map((i) => i.track.key) });
const none = () => false;

describe('planEnqueue', () => {
  test('new remote songs join the end of the queue as queued', () => {
    const q = queue(item('a'));
    const r = planEnqueue(q.items, q.order, [track('b'), track('c')], none, fresh)!;
    expect(r.order).toEqual(['r:a', 'r:b', 'r:c']);
    expect(r.items['r:b']).toEqual({ track: track('b'), status: 'queued' });
    expect(r.restarted).toEqual([]);
  });

  test('on-device songs and downloaded ones are ignored; nothing to add is null', () => {
    const q = queue();
    expect(planEnqueue(q.items, q.order, [track('l', { origin: 'local', key: 'l:l' }), track('d')], (k) => k === 'r:d', fresh)).toBeNull();
  });

  test('a song already waiting or running keeps its place and state', () => {
    const q = queue(item('a', 'downloading'), item('b'));
    expect(planEnqueue(q.items, q.order, [track('a'), track('b')], none, fresh)).toBeNull();
  });

  test('a failed song starts over where it was, and its retry timer is reported to clear', () => {
    const q = queue(item('a', 'error', { error: 'boom', attempts: 2 }), item('b'));
    const r = planEnqueue(q.items, q.order, [track('a')], none, fresh)!;
    expect(r.order).toEqual(['r:a', 'r:b']);
    expect(r.items['r:a']).toEqual({ track: track('a'), status: 'queued' });
    expect(r.restarted).toEqual(['r:a']);
  });

  test('the same song twice in one call is queued once; the input is not mutated', () => {
    const q = queue();
    const r = planEnqueue(q.items, q.order, [track('a'), track('a')], none, fresh)!;
    expect(r.order).toEqual(['r:a']);
    expect(q.order).toEqual([]);
    expect(q.items).toEqual({});
  });
});

describe('missingFrom (what an automatic caller may queue)', () => {
  test('skips downloaded songs and every song the queue knows, failed ones included', () => {
    const tracks = [track('new'), track('done'), track('failed'), track('l', { origin: 'local', key: 'l:l' })];
    expect(missingFrom(tracks, (k) => k === 'r:done', (k) => k === 'r:failed').map((t) => t.id)).toEqual(['new']);
  });
});

describe('requeueFailedItems', () => {
  const failed = (id: string, over: QueueItemState = {}) => item(id, 'error', { error: 'x', attempts: 3, retrying: true, ...over });

  test('accepted failures go back to queued with a fresh round of retries', () => {
    const q = queue(failed('a', { permanent: true, auth: true }), item('b'), failed('c'));
    const r = requeueFailedItems(q.items, () => true)!;
    expect(r.keys).toEqual(['r:a', 'r:c']);
    expect(r.items['r:a']).toMatchObject({ status: 'queued', error: undefined, attempts: 0, retrying: false, permanent: false, auth: false });
    expect(r.items['r:b']).toBe(q.items['r:b']);
  });

  test('a network comeback leaves permanent failures alone; the user retry takes them too', () => {
    const q = queue(failed('a', { permanent: true }), failed('b'));
    expect(requeueFailedItems(q.items, (it) => !it.permanent)!.keys).toEqual(['r:b']);
    expect(requeueFailedItems(q.items, () => true)!.keys).toEqual(['r:a', 'r:b']);
  });

  test('a new token only retries what the server refused', () => {
    const q = queue(failed('a', { auth: true }), failed('b'));
    expect(requeueFailedItems(q.items, (it) => it.auth === true)!.keys).toEqual(['r:a']);
  });

  test('nothing failed: null', () => {
    const q = queue(item('a'), item('b', 'downloading'));
    expect(requeueFailedItems(q.items, () => true)).toBeNull();
  });
});

describe('restoreFailedItems', () => {
  test('failed rows come back permanent, with their error (or "Failed") and token flag', () => {
    const q = queue(item('a'));
    const r = restoreFailedItems(q.items, q.order, [{ track: track('b'), error: 'Gone', auth: false }, { track: track('c'), auth: true }], none)!;
    expect(r.order).toEqual(['r:a', 'r:b', 'r:c']);
    expect(r.items['r:b']).toEqual({ track: track('b'), status: 'error', error: 'Gone', permanent: true, auth: false });
    expect(r.items['r:c']).toMatchObject({ error: 'Failed', permanent: true, auth: true });
  });

  test('a song downloaded or queued meanwhile is not restored as failed; nothing to restore is null', () => {
    const q = queue(item('a'));
    expect(restoreFailedItems(q.items, q.order, [{ track: track('a') }, { track: track('d') }], (k) => k === 'r:d')).toBeNull();
  });
});

describe('the saved queue', () => {
  const ser = (t: T) => `${t.id}!`;
  const parse = (s: string): T | null => (s.endsWith('!') ? track(s.slice(0, -1)) : null);

  test('waiting and running items are bare tracks; failed ones carry how they failed, in queue order', () => {
    const q = queue(
      item('a'),
      item('b', 'downloading'),
      item('c', 'error', { error: 'Gone', permanent: true }),
      item('d', 'error', { auth: true }),
      item('e', 'error'),
    );
    expect(serializeQueue(q.items, q.order, ser)).toEqual([
      { track: 'a!' },
      { track: 'b!' },
      { track: 'c!', error: 'Gone', permanent: true },
      { track: 'd!', error: 'Failed', auth: true },
      { track: 'e!', error: 'Failed' },
    ]);
  });

  test('save then load: waiting songs retry, permanent failures come back as failed rows', () => {
    const q = queue(item('a'), item('c', 'error', { error: 'Gone', permanent: true }), item('d', 'error', { error: 'x', auth: true }));
    // A failure that is retried automatically (not permanent) is saved with its error but loads as a song to retry.
    const raw = JSON.stringify(serializeQueue(q.items, q.order, ser));
    const r = parseSavedQueue(raw, parse);
    expect(r.retry.map((t) => t.id)).toEqual(['a', 'd']);
    expect(r.failed).toEqual([{ track: track('c'), error: 'Gone', auth: false }]);
  });

  test('a v1 queue (bare strings) is all songs to retry', () => {
    expect(parseSavedQueue(JSON.stringify(['a!', 'b!']), parse).retry.map((t) => t.id)).toEqual(['a', 'b']);
  });

  test('rows saved before the auth flag: the old refused-token message still marks a token failure', () => {
    const raw = JSON.stringify([{ track: 'a!', error: 'The server refused the access token', permanent: true }, { track: 'b!', error: 'Gone', permanent: true }]);
    expect(parseSavedQueue(raw, parse).failed.map((f) => f.auth)).toEqual([true, false]);
  });

  test('rows whose track cannot be read are dropped; text that is not JSON throws (the caller discards it)', () => {
    expect(parseSavedQueue(JSON.stringify(['bad', { track: 'worse', permanent: true }, 'ok!']), parse)).toEqual({ retry: [track('ok')], failed: [] });
    expect(() => parseSavedQueue('{oops', parse)).toThrow();
  });
});

describe('network policy and retry backoff', () => {
  test('offline never downloads; unknown connectivity does', () => {
    expect(networkAllows(false, true, false)).toBe(false);
    expect(networkAllows(undefined, false, false)).toBe(true);
    expect(networkAllows(true, false, false)).toBe(true);
  });

  test('Wi-Fi only: unmetered networks (Wi-Fi, Ethernet) only', () => {
    expect(networkAllows(true, true, true)).toBe(true);
    expect(networkAllows(true, false, true)).toBe(false);
    expect(networkAllows(false, true, true)).toBe(false);
  });

  test('a failure is retried after 5 s, 30 s, 2 min, then shows as failed; permanent ones are never retried', () => {
    expect([1, 2, 3, 4].map((n) => retryDelay(n, false))).toEqual([5_000, 30_000, 120_000, undefined]);
    expect(RETRY_DELAYS_MS).toHaveLength(3);
    expect(retryDelay(1, true)).toBeUndefined();
  });
});

describe('planLikedDownloads (Download liked songs)', () => {
  const MB = 1024 * 1024;
  const GB = 1024 * MB;
  const likes = [track('a', { sizeBytes: 10 * MB }), track('b', { sizeBytes: 20 * MB }), track('c', { sizeBytes: 30 * MB })];

  test('the floor is 1 GB', () => {
    expect(AUTO_DOWNLOAD_FLOOR_BYTES).toBe(GB);
  });

  test('everything when free space is unknown or plentiful', () => {
    expect(planLikedDownloads(likes, null, none)).toHaveLength(3);
    expect(planLikedDownloads(likes, 10 * GB, none)).toHaveLength(3);
  });

  test('stops at the first song that would eat into the floor, so the rest wait', () => {
    expect(planLikedDownloads(likes, GB + 35 * MB, none).map((t) => t.id)).toEqual(['a', 'b']);
    expect(planLikedDownloads(likes, GB, none)).toEqual([]);
    expect(planLikedDownloads(likes, 500 * MB, none)).toEqual([]);
  });

  test('songs already downloaded or queued do not use up the budget', () => {
    // Only 'c' is new: 30 MB fits in 40 MB above the floor even though a + b (30 MB) are handled.
    expect(planLikedDownloads(likes, GB + 40 * MB, (k) => k === 'r:a' || k === 'r:b').map((t) => t.id)).toEqual(['c']);
  });

  test('on-device songs are never queued', () => {
    expect(planLikedDownloads([track('l', { origin: 'local', key: 'l:l' })], null, none)).toEqual([]);
  });
});
