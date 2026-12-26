import { serverFetch } from './server-route';
import { AppState } from 'react-native';

import { coalesce } from './coalesce';
import { setFavourite, markPlayed, fetchFavourites, isRefusal, jellyfinClient, mapSong, playingBody, stoppedBody, PROGRESS_EVERY_MS, sessionIdOf, type JellyfinCall } from './jellyfin';
import { favouriteRound } from './jellyfin-plan';
import { applyServerLikes, fetchRemoteLikeTimes, fetchUnlikedIds } from './library';
import { libIndex } from './lib-index';
import { predictServed } from './stream-quality-pure';
import { currentStreamKbps } from './stream-quality';
import { getJellyfin, getServerBase, kv, settingsStore } from './settings';
import { drainScrobbles, parseScrobbleQueue, parseStarBase, serializeScrobbleQueue, type Scrobble } from './subsonic-queue';
import { fromApiTrack } from './tracks';
import type { AppTrack } from './types';
import { errorMessage, randomId } from './util';

/**
 * Keeps a Jellyfin server in step with the app, the way core/subsonic-sync.ts does for Navidrome:
 * - plays: "now playing" when a song starts (POST /Sessions/Playing), a sparse progress heartbeat, and a stop when the
 *   next song replaces it (POST /Sessions/Playing/Stopped, at the position reached). Jellyfin counts a play when a song
 *   starts (as its own apps do), so a play whose start reached the server needs nothing more. A play whose start didn't
 *   (offline: downloads, a server that was down) waits in a queue once it counts as played (stats.ts threshold) and goes
 *   out with the time it was played (POST /UserPlayedItems?datePlayed=) as soon as the server answers.
 * - likes ⇄ favourites, both ways, merged against the set both sides last agreed on (see jellyfin-plan.ts).
 * Nothing runs on a Blednify or Subsonic server. Plays are gated by the same "Report plays to the server" switch.
 */

const K_PLAYS = 'jellyfin.plays';
const K_STARS = 'jellyfin.stars';
const TIMEOUT_MS = 15_000;

type Conn = { server: string; call: JellyfinCall; base: string; userId: string };

function conn(): Conn | null {
  const auth = getJellyfin();
  if (!auth) return null;
  const base = getServerBase();
  // One caller per request so each gets its own timeout.
  const call: JellyfinCall = async (method, path, body, opts) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      return await jellyfinClient(base, auth, ctrl.signal, serverFetch)(method, path, body, opts);
    } finally {
      clearTimeout(t);
    }
  };
  return { server: `${base}|${auth.user}`, call, base, userId: auth.userId };
}

// ---------------------------------------------------------------------------------------------
// Plays

const readQueue = (): Scrobble[] => parseScrobbleQueue(kv.getString(K_PLAYS));
const writeQueue = (q: Scrobble[]) => kv.set(K_PLAYS, serializeScrobbleQueue(q));

const reporting = (t: AppTrack) => t.origin === 'remote' && settingsStore.getState().reportPlays;

/** The song Jellyfin was last told is playing: its session, so Stopped can close it. */
let active: { id: string; sessionId: string; positionMs: number; lastProgressAt: number; transcoding: boolean; closed: boolean; started: boolean } | null = null;

const willTranscode = (t: AppTrack) => predictServed(t, currentStreamKbps(), 'jellyfin') !== null;

function closeActive(c: Conn, positionMs: number) {
  const a = active;
  if (!a || a.closed) return;
  a.closed = true;
  c.call('POST', '/Sessions/Playing/Stopped', stoppedBody({ id: a.id, sessionId: a.sessionId, positionMs })).catch(() => {});
}

/** `track` started playing. */
export function reportNowPlaying(track: AppTrack): void {
  const c = conn();
  if (!c || !reporting(track)) return;
  // The previous song ended without counting as played (skipped): close its session where it stopped.
  if (active) closeActive(c, active.positionMs);
  const sessionId = sessionIdOf(randomId());
  const transcoding = willTranscode(track);
  const mine = { id: track.id, sessionId, positionMs: 0, lastProgressAt: Date.now(), transcoding, closed: false, started: false };
  active = mine;
  // `started` is what says the server knows (and counted) this play: only then is there nothing to queue for it.
  c.call('POST', '/Sessions/Playing', playingBody({ id: track.id, sessionId, positionMs: 0, transcoding }))
    .then(() => void (mine.started = true))
    .catch(() => {});
}

/** The position of the playing song, a few times a minute at most: the server keeps showing it as playing. */
export function reportProgress(track: AppTrack, positionMs: number): void {
  const a = active;
  if (!a || a.closed || a.id !== track.id) return;
  a.positionMs = positionMs;
  const now = Date.now();
  if (now - a.lastProgressAt < PROGRESS_EVERY_MS) return;
  const c = conn();
  if (!c || !reporting(track)) return;
  a.lastProgressAt = now;
  c.call('POST', '/Sessions/Playing/Progress', playingBody({ id: a.id, sessionId: a.sessionId, positionMs, transcoding: a.transcoding })).catch(() => {});
}

/** `track` played long enough to count as a play. */
export function reportPlayed(track: AppTrack): void {
  const c = conn();
  if (!c || !reporting(track)) return;
  // The server counted it when the song started.
  if (active?.id === track.id && active.started) return;
  writeQueue([...readQueue(), { s: c.server, id: track.id, t: Date.now() }]);
  void flushPlays();
}

let flushing = false;

/** Sends the queued plays for the current server, oldest first, each with its time; stops at the first one the server doesn't answer. */
export async function flushPlays(): Promise<void> {
  const c = conn();
  if (!c || flushing) return;
  flushing = true;
  try {
    await drainScrobbles(c.server, {
      read: readQueue,
      write: writeQueue,
      send: async (next) => void (await markPlayed(c.call, c.userId, next.id, new Date(next.t).toISOString())),
      refused: isRefusal,
    });
  } finally {
    flushing = false;
  }
}

// ---------------------------------------------------------------------------------------------
// Likes ⇄ favourites

const readBase = (server: string) => parseStarBase(kv.getString(K_STARS), server);

let applying = false;

/** Merges likes and favourites once. Throws when the server can't be reached; nothing is half-applied then. */
async function syncFavouritesOnce(): Promise<void> {
  const c = conn();
  if (!c) return;
  await favouriteRound({
    server: c.server,
    list: () => fetchFavourites(c.call, c.server, c.userId),
    set: async (id, on) => void (await setFavourite(c.call, c.userId, id, on)),
    localLikes: () => fetchRemoteLikeTimes(null),
    unliked: fetchUnlikedIds,
    readBase: () => readBase(c.server),
    apply: async (add, remove) => {
      applying = true;
      try {
        await applyServerLikes(
          add.map(({ item, at }) => ({ track: fromApiTrack(mapSong(item), c.base), at })),
          remove,
        );
      } finally {
        applying = false;
      }
    },
    writeBase: (b) => kv.set(K_STARS, JSON.stringify(b)),
    now: Date.now,
  });
}

/** Runs a favourites sync now, or once more after the one running. */
export const syncFavourites = coalesce(syncFavouritesOnce);

let soonTimer: ReturnType<typeof setTimeout> | null = null;
function syncSoon(ms: number) {
  if (!getJellyfin()) return;
  if (soonTimer) clearTimeout(soonTimer);
  soonTimer = setTimeout(() => {
    soonTimer = null;
    void syncFavourites().catch((e) => console.warn('[jellyfin] favourites sync failed', errorMessage(e)));
    void flushPlays();
  }, ms);
}

let started = false;

export function startJellyfinSync(): void {
  if (started) return;
  started = true;
  // Headless (Android Auto) timers may not fire: start the first round directly.
  if (getJellyfin()) {
    void syncFavourites().catch((e) => console.warn('[jellyfin] favourites sync failed', errorMessage(e)));
    void flushPlays();
  }
  AppState.addEventListener('change', (s) => {
    if (s === 'active') syncSoon(500);
  });
  libIndex.subscribe((s, prev) => {
    if (s.liked !== prev.liked && !applying) syncSoon(1_500);
  });
  settingsStore.subscribe((s, prev) => {
    if (s.serverUrl !== prev.serverUrl || s.jellyfin !== prev.jellyfin || s.serverKind !== prev.serverKind) syncSoon(500);
  });
}
