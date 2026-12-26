import { serverFetchOnce } from './server-route';
import { AppState } from 'react-native';

import { coalesce } from './coalesce';
import { applyServerLikes, fetchRemoteLikeTimes, fetchUnlikedIds } from './library';
import { libIndex } from './lib-index';
import { subsonicIdentity } from './server-identity';
import { getServerBase, getSubsonic, kv, settingsStore } from './settings';
import { isSubsonicId, list, mapSong, subsonicClient, SubsonicError, type SubsonicFetch } from './subsonic';
import { drainScrobbles, parseScrobbleQueue, parseStarBase, serializeScrobbleQueue, starRound, type Scrobble } from './subsonic-queue';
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

type Conn = { server: string; call: SubsonicFetch; base: string; identity: string };

function conn(): Conn | null {
  const auth = getSubsonic();
  if (!auth) return null;
  const base = getServerBase();
  const call: SubsonicFetch = async (method, params) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      return await subsonicClient(base, auth, ctrl.signal, serverFetchOnce)(method, params);
    } finally {
      clearTimeout(t);
    }
  };
  return { server: `${base}|${auth.user}`, call, base, identity: subsonicIdentity(base, auth.user) };
}

/** The server answered and refused (as opposed to not answering): retrying won't help. */
const refused = (e: unknown) => e instanceof SubsonicError && e.code !== null;

// ---------------------------------------------------------------------------------------------
// Plays

const readQueue = (): Scrobble[] => parseScrobbleQueue(kv.getString(K_SCROBBLES));
const writeQueue = (q: Scrobble[]) => kv.set(K_SCROBBLES, serializeScrobbleQueue(q));

const reporting = (t: AppTrack) => t.origin === 'remote' && isSubsonicId(t.id) && settingsStore.getState().reportPlays;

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

let applying = false;

/** Merges likes and stars once (`starRound`). Throws when the server can't be reached; nothing is half-applied then. */
async function syncStarsOnce(): Promise<void> {
  const c = conn();
  if (!c) return;
  await starRound({
    server: c.server,
    list: async () => list((await c.call('getStarred2')).starred2?.song).filter((s) => !s.isDir),
    set: async (id, on) => void (await c.call(on ? 'star' : 'unstar', { id })),
    refused,
    localLikes: () => fetchRemoteLikeTimes(c.identity),
    unliked: fetchUnlikedIds,
    readBase: () => readBase(c.server),
    apply: async (add, remove) => {
      applying = true;
      try {
        // Stamped with the login the answer came from, not the one saved by the time it arrives (a switch can happen meanwhile).
        await applyServerLikes(add.map(({ song, at }) => ({ track: { ...fromApiTrack(mapSong(song), c.base), srv: c.identity }, at })), remove);
      } finally {
        applying = false;
      }
    },
    writeBase: (b) => kv.set(K_STARS, JSON.stringify(b)),
    now: Date.now,
  });
}

/** Runs a star sync now, or once more after the one running. */
export const syncStars = coalesce(syncStarsOnce);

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
