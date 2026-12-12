import { AppState } from 'react-native';

import { applyServerLikes, fetchRemoteLikeTimes } from './library';
import { libIndex } from './lib-index';
import { getServerBase, getSubsonic, kv, settingsStore } from './settings';
import { list, mapSong, subsonicClient, SubsonicError, type SubsonicFetch } from './subsonic';
import { mergeStars } from './star-merge';
import { drainScrobbles, parseScrobbleQueue, parseStarBase, serializeScrobbleQueue, settleStars, type Scrobble, type StarBase } from './subsonic-queue';
import { fromApiTrack } from './tracks';
import type { AppTrack } from './types';
import { errorMessage } from './util';

/**
 * Keeps a Subsonic server (Navidrome…) in step with the app, the way its own clients do:
 * - plays: "now playing" when a song starts and a scrobble once it counts as played (stats.ts threshold). Scrobbles
 *   wait in a queue while the server can't be reached and go out with the time they were played.
 * - likes ⇄ stars, both ways, merged against the set both sides last agreed on (see mergeStars).
 * Nothing runs on a Blednify server.
 */

const K_SCROBBLES = 'subsonic.scrobbles';
const K_STARS = 'subsonic.stars';
const TIMEOUT_MS = 15_000;
const FANOUT = 4;

type Conn = { server: string; call: SubsonicFetch; base: string };

function conn(): Conn | null {
  const auth = getSubsonic();
  if (!auth) return null;
  const base = getServerBase();
  const call: SubsonicFetch = async (method, params) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      return await subsonicClient(base, auth, ctrl.signal)(method, params);
    } finally {
      clearTimeout(t);
    }
  };
  return { server: `${base}|${auth.user}`, call, base };
}

/** The server answered and refused (as opposed to not answering): retrying won't help. */
const refused = (e: unknown) => e instanceof SubsonicError && e.code !== null;

// ---------------------------------------------------------------------------------------------
// Plays

const readQueue = (): Scrobble[] => parseScrobbleQueue(kv.getString(K_SCROBBLES));
const writeQueue = (q: Scrobble[]) => kv.set(K_SCROBBLES, serializeScrobbleQueue(q));

const reporting = (t: AppTrack) => t.origin === 'remote' && settingsStore.getState().reportPlays;

/** `track` started playing. */
export function reportNowPlaying(track: AppTrack): void {
  const c = conn();
  if (!c || !reporting(track)) return;
  c.call('scrobble', { id: track.id, submission: 'false' }).catch(() => {});
}

/** `track` played long enough to count as a play. */
export function reportPlayed(track: AppTrack): void {
  const c = conn();
  if (!c || !reporting(track)) return;
  writeQueue([...readQueue(), { s: c.server, id: track.id, t: Date.now() }]);
  void flushScrobbles();
}

let flushing = false;

/** Sends the queued plays for the current server, oldest first; stops at the first one the server doesn't answer. */
export async function flushScrobbles(): Promise<void> {
  const c = conn();
  if (!c || flushing) return;
  flushing = true;
  try {
    await drainScrobbles(c.server, {
      read: readQueue,
      write: writeQueue,
      send: async (next) => void (await c.call('scrobble', { id: next.id, time: next.t, submission: 'true' })),
      refused,
    });
  } finally {
    flushing = false;
  }
}

// ---------------------------------------------------------------------------------------------
// Likes ⇄ stars

const readBase = (server: string) => parseStarBase(kv.getString(K_STARS), server);

async function eachLimited<T>(items: readonly T[], fn: (t: T) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(FANOUT, items.length) }, async () => {
      while (i < items.length) await fn(items[i++]!);
    }),
  );
}

let applying = false;
let running: Promise<void> | null = null;
let again = false;

/** Merges likes and stars once. Throws when the server can't be reached; nothing is half-applied then. */
async function syncStarsOnce(): Promise<void> {
  const c = conn();
  if (!c) return;
  const startedAt = Date.now();
  const starred = list((await c.call('getStarred2')).starred2?.song).filter((s) => !s.isDir);
  const byId = new Map(starred.map((s) => [s.id, s]));
  const local = await fetchRemoteLikeTimes();
  const base = readBase(c.server);
  const plan = mergeStars(new Set(byId.keys()), local, base);

  // Navidrome answers ok to starring an id it doesn't have, so what took is read back (see settleStars).
  let readBack = new Set<string>();
  if (plan.star.length) {
    await eachLimited(plan.star, async (id) => {
      try {
        await c.call('star', { id });
      } catch (e) {
        if (!refused(e)) throw e;
      }
    });
    readBack = new Set(list((await c.call('getStarred2')).starred2?.song).map((s) => s.id));
  }
  await eachLimited(plan.unstar, async (id) => {
    try {
      await c.call('unstar', { id });
    } catch (e) {
      if (!refused(e)) throw e;
    }
  });
  const { agreed, gone } = settleStars(byId.keys(), plan.star, readBack, plan.unstar, !!base);

  const add = plan.like.map((id) => {
    const s = byId.get(id)!;
    const at = s.starred ? Date.parse(s.starred) : NaN;
    return { track: fromApiTrack(mapSong(s), c.base), at: Number.isFinite(at) ? at : startedAt };
  });
  applying = true;
  try {
    await applyServerLikes(add, [...plan.unlike, ...gone]);
  } finally {
    applying = false;
  }
  const next: StarBase = { s: c.server, ids: [...agreed], since: base?.since ?? startedAt };
  kv.set(K_STARS, JSON.stringify(next));
}

/** Runs a star sync now, or once more after the one running. */
export function syncStars(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await syncStarsOnce();
    } while (again);
  })().finally(() => {
    running = null;
  });
  return running;
}

let soonTimer: ReturnType<typeof setTimeout> | null = null;
function syncSoon(ms: number) {
  if (!getSubsonic()) return;
  if (soonTimer) clearTimeout(soonTimer);
  soonTimer = setTimeout(() => {
    soonTimer = null;
    void syncStars().catch((e) => console.warn('[subsonic] star sync failed', errorMessage(e)));
    void flushScrobbles();
  }, ms);
}

let started = false;

export function startSubsonicSync(): void {
  if (started) return;
  started = true;
  // Headless (Android Auto) timers may not fire: start the first round directly.
  if (getSubsonic()) {
    void syncStars().catch((e) => console.warn('[subsonic] star sync failed', errorMessage(e)));
    void flushScrobbles();
  }
  AppState.addEventListener('change', (s) => {
    if (s === 'active') syncSoon(500);
  });
  libIndex.subscribe((s, prev) => {
    if (s.liked !== prev.liked && !applying) syncSoon(1_500);
  });
  settingsStore.subscribe((s, prev) => {
    if (s.serverUrl !== prev.serverUrl || s.subsonic !== prev.subsonic || s.serverKind !== prev.serverKind) syncSoon(500);
  });
}
