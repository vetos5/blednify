import type { QueryClient } from '@tanstack/react-query';

import type { ApiHealth } from './api';
import { queryClient } from './query-client';
import { settingsStore } from './settings';

/**
 * The app learns that the server's library changed (it rescans its music folder on a timer, or after an upload) from
 * the health answer it already polls: when the song count differs from the last one seen for that server, the
 * catalog queries (Home's "New on server", Songs, Albums, Artists, album/artist pages, search) are refetched.
 * Health is asked again on every return to the foreground and every minute while the app is open, so a rescan shows
 * up without a pull to refresh. Nothing is asked for here; a Navidrome or Jellyfin server and an unreachable one do nothing.
 */

/** At most one catalog refresh per this long, however often the count moves (a long scan raises it step by step). */
export const CATALOG_REFRESH_MIN_MS = 30_000;

type Clock = { now(): number; setTimeout(fn: () => void, ms: number): unknown; clearTimeout(handle: unknown): void };
const realClock: Clock = { now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };

export type LibraryWatch = {
  /** A health answer for `base` carried this song count (undefined: the server didn't say). */
  observe(base: string, count: number | undefined): void;
};

export function createLibraryWatch(opts: { refresh(base: string): void; minIntervalMs?: number; clock?: Clock }): LibraryWatch {
  const { refresh, minIntervalMs = CATALOG_REFRESH_MIN_MS, clock = realClock } = opts;
  let last: { base: string; count: number } | null = null;
  let lastRun = -Infinity;
  let timer: unknown = null;

  const run = (base: string) => {
    timer = null;
    // The server was switched while a refresh waited: it belongs to the old one.
    if (last?.base !== base) return;
    lastRun = clock.now();
    refresh(base);
  };

  return {
    observe(base, count) {
      if (!base || typeof count !== 'number') return;
      if (last?.base !== base) {
        // First answer from this server (or a new one): nothing to compare with, and a server change refetches anyway.
        if (timer !== null) clock.clearTimeout(timer);
        timer = null;
        last = { base, count };
        return;
      }
      if (count === last.count) return;
      last.count = count;
      if (timer !== null) return; // one is already waiting; it reads the newest state when it runs
      const wait = lastRun + minIntervalMs - clock.now();
      if (wait <= 0) run(base);
      else timer = clock.setTimeout(() => run(base), wait);
    },
  };
}

const CATALOG_KEYS = ['tracks', 'albums', 'artists', 'album', 'artist', 'search'] as const;

/** Refetch what the server's catalog feeds (active queries now, the rest when next shown). */
export function refreshServerCatalog(client: QueryClient, base: string): void {
  for (const key of CATALOG_KEYS) void client.invalidateQueries({ queryKey: [key, base] });
}

/** Watches the health queries in the query cache (see above); call once. Returns the function that stops it. */
export function startLibraryWatch(client: QueryClient = queryClient, isRemote: () => boolean = () => settingsStore.getState().serverKind !== 'blednify'): () => void {
  const watch = createLibraryWatch({ refresh: (base) => refreshServerCatalog(client, base) });
  const observe = (queryKey: readonly unknown[], data: unknown) => {
    if (queryKey[0] !== 'health' || isRemote()) return;
    watch.observe(String(queryKey[1] ?? ''), (data as ApiHealth | undefined)?.trackCount);
  };
  // The newest answer that is already there is the baseline (the catalog was loaded alongside it); older ones are for
  // a token that has since changed.
  const newest = client.getQueryCache().findAll({ queryKey: ['health'] }).sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)[0];
  if (newest) observe(newest.queryKey, newest.state.data);
  return client.getQueryCache().subscribe((event) => {
    if (event.type === 'updated' && event.action.type === 'success') observe(event.query.queryKey, event.query.state.data);
  });
}
