// Rules of selecting several songs at once (see selection.ts, components/SelectionBars.tsx), free of React so they can be tested.
// A selection is a set of track keys; the list it belongs to gives the order.

import type { AppTrack } from '@/core';

export type Keys = ReadonlySet<string>;

export const NO_KEYS: Keys = new Set();

/** The keys of a list, once each and in list order (a playlist can hold a song twice; both rows are one selection). */
export function uniqueKeys(tracks: readonly { key: string }[]): string[] {
  return [...new Set(tracks.map((t) => t.key))];
}

/** `keys` with `key` added, or removed when it was in. */
export function toggleKey(keys: Keys, key: string): Keys {
  const next = new Set(keys);
  if (!next.delete(key)) next.add(key);
  return next;
}

/**
 * `keys` plus every song from `anchor` to `target` in the list (either way round, both ends included), as a shift-click
 * does. With no usable anchor it is just `target`.
 */
export function addRange(keys: Keys, order: readonly string[], anchor: string | null, target: string): Keys {
  const to = order.indexOf(target);
  const from = anchor === null ? -1 : order.indexOf(anchor);
  const next = new Set(keys);
  if (to < 0) return next;
  if (from < 0) {
    next.add(target);
    return next;
  }
  for (let i = Math.min(from, to); i <= Math.max(from, to); i++) next.add(order[i]!);
  return next;
}

/** True when the list has songs and every one is selected (what "Select all" turns into "Deselect all"). */
export function allSelected(keys: Keys, order: readonly string[]): boolean {
  return order.length > 0 && order.every((k) => keys.has(k));
}

/**
 * The selection once the list changed under it: keys of songs that are gone are dropped. The same set comes back when
 * nothing vanished, so a store update (and every row's selector) can be skipped.
 */
export function pruneKeys(keys: Keys, order: readonly string[]): Keys {
  if (!keys.size) return keys;
  const present = new Set(order);
  let gone = false;
  for (const k of keys) {
    if (!present.has(k)) {
      gone = true;
      break;
    }
  }
  if (!gone) return keys;
  return new Set([...keys].filter((k) => present.has(k)));
}

/** The selected songs in list order, once each. */
export function selectedTracks<T extends { key: string }>(tracks: readonly T[], keys: Keys): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const t of tracks) {
    if (keys.has(t.key) && !seen.has(t.key)) {
      seen.add(t.key);
      out.push(t);
    }
  }
  return out;
}

/** Where every selected song sits in a playlist (a song held twice gives two positions): what "Remove from this playlist" takes out. */
export function selectedPositions(tracks: readonly { key: string }[], keys: Keys): number[] {
  const out: number[] = [];
  tracks.forEach((t, i) => {
    if (keys.has(t.key)) out.push(i);
  });
  return out;
}

/** What the batch actions apply to: each list holds the selected songs it can act on. An empty list hides the action. */
export type BatchPlan = {
  /** `unlike` when every selected song is liked, otherwise `like` (for the ones that are not). */
  like: 'like' | 'unlike' | null;
  likeTargets: AppTrack[];
  download: AppTrack[];
  removeDownload: AppTrack[];
  deleteLocal: AppTrack[];
  upload: AppTrack[];
  deleteServer: AppTrack[];
};

export type BatchContext = {
  liked: (key: string) => boolean;
  downloaded: (key: string) => boolean;
  /** The device can keep files (not the web app). */
  fileStorage: boolean;
  /** Admin mode with a token: upload and delete on the server. */
  admin: boolean;
};

export function planBatch(tracks: readonly AppTrack[], ctx: BatchContext): BatchPlan {
  const unliked = tracks.filter((t) => !ctx.liked(t.key));
  const remote = tracks.filter((t) => t.origin === 'remote');
  const local = tracks.filter((t) => t.origin === 'local' && !t.network);
  const streamable = tracks.filter((t) => t.origin === 'remote' || t.network);
  return {
    like: tracks.length === 0 ? null : unliked.length === 0 ? 'unlike' : 'like',
    likeTargets: unliked.length === 0 ? [...tracks] : unliked,
    download: ctx.fileStorage ? streamable.filter((t) => !ctx.downloaded(t.key)) : [],
    removeDownload: ctx.fileStorage ? streamable.filter((t) => ctx.downloaded(t.key)) : [],
    deleteLocal: local,
    upload: ctx.admin ? local : [],
    deleteServer: ctx.admin ? remote : [],
  };
}

/** Toast text after a batch that ran one step per song: everything done, or how far it got before a step failed. */
export function batchOutcome(done: number, total: number, doneText: string): { text: string; ok: boolean } {
  if (done === total) return { text: doneText, ok: true };
  return { text: done === 0 ? 'Nothing was changed' : `Stopped after ${done} of ${total}`, ok: false };
}
