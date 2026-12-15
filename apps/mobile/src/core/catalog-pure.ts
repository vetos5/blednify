// The pure part of the server catalog (core/catalog.ts): paging, "why can't I show this" and de-duplication. No React,
// no network of its own, so it is unit-tested (test/catalog.test.ts).
import { ApiError } from './api';
import { dedupeByKey } from './tracks';
import type { Origin } from './types';

/** Why server content couldn't be shown: `offline` (no network, server down) or `refused` (token not accepted). */
export type Unreachable = false | 'offline' | 'refused';

type QueryOutcome = { isError: boolean; data: unknown; error: unknown };

const refusedOrOffline = (error: unknown): Unreachable =>
  error instanceof ApiError && (error.status === 401 || error.status === 403) ? 'refused' : 'offline';

/** Why a whole-catalog list couldn't load (it has no "not found"). Nothing is wrong while there is data to show. */
export function listUnreachable(q: QueryOutcome): Unreachable {
  if (!q.isError || q.data) return false;
  return refusedOrOffline(q.error);
}

/** A remote query failed for a reason other than "not found" (an album or artist that isn't there isn't an outage). */
export function failedToReach(q: QueryOutcome): Unreachable {
  if (!q.isError || q.data) return false;
  if (q.error instanceof ApiError && q.error.status === 404) return false;
  return refusedOrOffline(q.error);
}

/** The next `offset` of a paged list, or undefined at the end (an empty page also ends it, whatever `total` says). */
export function nextOffset(last: { offset: number; items: readonly unknown[]; total: number }): number | undefined {
  const next = last.offset + last.items.length;
  return last.items.length > 0 && next < last.total ? next : undefined;
}

/** Reads a whole paged list: asks for page after page (at `out.length`) until `total` is reached or a page is empty. */
export async function fetchAllPages<T>(page: (offset: number) => Promise<{ items: T[]; total: number }>): Promise<T[]> {
  const out: T[] = [];
  for (;;) {
    const p = await page(out.length);
    out.push(...p.items);
    if (!p.items.length || out.length >= p.total) return out;
  }
}

/** Albums or artists from several sources, one per origin and id (the first wins). */
export const dedupeById = <T extends { id: string; origin: Origin }>(items: readonly T[]): T[] =>
  dedupeByKey(items.map((it) => ({ key: `${it.origin}:${it.id}`, it }))).map((x) => x.it);

/** Who the saved login is, as far as a cached answer is concerned: another kind of server or another user is another one. */
export function serverIdentity(s: { serverKind: string; subsonic: { user: string } | null; jellyfin: { userId: string } | null }): string {
  return s.serverKind === 'subsonic' ? `subsonic:${s.subsonic?.user ?? ''}` : s.serverKind === 'jellyfin' ? `jellyfin:${s.jellyfin?.userId ?? ''}` : s.serverKind;
}

/**
 * What a search shows while the next answer loads: the previous one (so typing doesn't flash empty), but only while the
 * server is the same. The key is ['search', base, term, identity]; another base or identity means another server's
 * results, which must go at once instead of sitting there until the first answer.
 */
export function searchPlaceholder<T>(previous: T | undefined, previousKey: readonly unknown[] | undefined, key: readonly unknown[]): T | undefined {
  return previousKey && previousKey[1] === key[1] && previousKey[3] === key[3] ? previous : undefined;
}
