import Constants from 'expo-constants';
import { AppState, Platform } from 'react-native';
import { create, useStore } from 'zustand';

import {
  enqueue,
  flushQueue,
  rateLimitWait,
  submitListens,
  trackMetadata,
  validateToken,
  type LbFetch,
  type QueuedListen,
} from './listenbrainz';
import { secrets } from './secrets';
import { kv } from './settings';
import type { AppTrack } from './types';
import { errorMessage } from './util';

/**
 * Opt-in ListenBrainz scrobbling: "playing now" when a song starts and a listen once it counts as played (the same
 * moments, and threshold, as Subsonic scrobbles and the stats). Server and on-device songs both count. Nothing is
 * sent unless the user pasted a token and left the switch on. Listens wait in a queue (kv) while ListenBrainz can't
 * be reached, and go out on the next listen, when the app comes to the foreground, or at startup: JS timers may not
 * run in the background on Android, so nothing here waits on one.
 */

const K_ACCOUNT = 'settings.listenbrainz';
const K_ENABLED = 'settings.listenbrainz.enabled';
const K_QUEUE = 'listenbrainz.queue';
const K_BLOCKED = 'listenbrainz.blockedUntil';
const TIMEOUT_MS = 20_000;
/** A flush that hasn't finished by then is treated as hung (its timeout timer may not have run in the background). */
const STALE_FLUSH_MS = 90_000;

type Account = { token: string; user: string };

function readAccount(): Account | null {
  try {
    const v = JSON.parse(secrets.get(K_ACCOUNT) ?? 'null') as Partial<Account> | null;
    return v?.token && v.user ? { token: v.token, user: v.user } : null;
  } catch {
    return null;
  }
}

function readQueue(): QueuedListen[] {
  try {
    const v = JSON.parse(kv.getString(K_QUEUE) ?? '[]') as unknown;
    return Array.isArray(v) ? (v as QueuedListen[]) : [];
  } catch {
    return [];
  }
}

function writeQueue(q: QueuedListen[]): void {
  if (q.length) kv.set(K_QUEUE, JSON.stringify(q));
  else kv.remove(K_QUEUE);
  lbStore.setState({ pending: q.length });
}

export type ListenBrainzState = {
  /** Signed-in ListenBrainz user, or null when not connected. */
  user: string | null;
  /** Sending is on (only meaningful while connected). */
  enabled: boolean;
  /** Listens waiting to be sent. */
  pending: number;
  /** Set when ListenBrainz refused the saved token; cleared by a successful send or a new token. */
  rejected: boolean;
};

let account = readAccount();

const lbStore = create<ListenBrainzState>(() => ({
  user: account?.user ?? null,
  enabled: !!account && (kv.getBoolean(K_ENABLED) ?? false),
  pending: readQueue().length,
  rejected: false,
}));

export function useListenBrainz(): ListenBrainzState {
  return useStore(lbStore, (s) => s);
}

const active = (): Account | null => (account && lbStore.getState().enabled ? account : null);

const version = (): string | null => Constants.expoConfig?.version ?? null;

/** The API asks for a User-Agent naming the app; browsers don't let a page set one. */
const extraHeaders = (): Record<string, string> | undefined =>
  Platform.OS === 'web' ? undefined : { 'User-Agent': `Blednify/${version() ?? '0'} ( https://github.com/vetos5/blednify )` };

const lbFetch: LbFetch = async (url, init) => {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
};

const blockedUntil = (): number => kv.getNumber(K_BLOCKED) ?? 0;
function setBlockedUntil(ms: number): void {
  if (ms > Date.now()) kv.set(K_BLOCKED, ms);
  else kv.remove(K_BLOCKED);
}

// ---------------------------------------------------------------------------------------------
// Account

/** Checks a pasted token with ListenBrainz. Returns the user name, or throws with a message to show. */
export async function connectListenBrainz(token: string): Promise<string> {
  const t = token.trim();
  if (!t) throw new Error('Paste your ListenBrainz user token');
  let check;
  try {
    check = await validateToken(t, lbFetch, extraHeaders());
  } catch {
    throw new Error('Could not reach ListenBrainz. Check your connection and try again.');
  }
  if (!check.valid) throw new Error('ListenBrainz didn’t accept this token. Copy it again from your ListenBrainz settings.');
  // Listens queued for another account aren't this one's to send.
  if (account && account.user !== check.user) writeQueue([]);
  account = { token: t, user: check.user };
  secrets.set(K_ACCOUNT, JSON.stringify(account));
  kv.set(K_ENABLED, true);
  lbStore.setState({ user: check.user, enabled: true, rejected: false });
  void flushListens();
  return check.user;
}

/** Forgets the token and drops the listens that weren't sent yet. */
export function disconnectListenBrainz(): void {
  account = null;
  secrets.set(K_ACCOUNT, null);
  kv.remove(K_ENABLED);
  kv.remove(K_BLOCKED);
  writeQueue([]);
  lbStore.setState({ user: null, enabled: false, rejected: false });
}

/** Pauses or resumes sending. While off nothing is sent or queued; listens queued before go out once it's back on. */
export function setListenBrainzEnabled(v: boolean): void {
  if (!account) return;
  kv.set(K_ENABLED, v);
  lbStore.setState({ enabled: v });
  if (v) void flushListens();
}

// ---------------------------------------------------------------------------------------------
// Plays

/** The song the player last announced, and when it started (ListenBrainz wants the start time of a listen). */
let started: { key: string; at: number } | null = null;

/** `track` started playing. */
export function lbNowPlaying(track: AppTrack): void {
  started = { key: track.key, at: Date.now() };
  const a = active();
  const meta = a && Date.now() >= blockedUntil() ? trackMetadata(track, version()) : null;
  if (!a || !meta) return;
  submitListens(a.token, 'playing_now', [{ track_metadata: meta }], lbFetch, extraHeaders()).then(
    (res) => {
      const wait = rateLimitWait(res);
      if (wait) setBlockedUntil(Date.now() + wait * 1000);
      if (res.status === 401) lbStore.setState({ rejected: true });
    },
    () => {},
  );
}

/** `track` played long enough to count as a play. */
export function lbPlayed(track: AppTrack): void {
  if (!active()) return;
  const meta = trackMetadata(track, version());
  if (!meta) return;
  const at = started?.key === track.key ? started.at : Date.now();
  const id = `${at.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  writeQueue(enqueue(readQueue(), { id, listened_at: Math.floor(at / 1000), track_metadata: meta }));
  void flushListens();
}

let flushingSince = 0;

/** Sends the queued listens (see flushQueue for what happens on each answer). Safe to call any time. */
export async function flushListens(): Promise<void> {
  const a = active();
  if (!a || Date.now() - flushingSince < STALE_FLUSH_MS) return;
  const mine = Date.now();
  flushingSince = mine;
  try {
    const r = await flushQueue({
      token: a.token,
      store: { read: readQueue, write: writeQueue },
      fetch: lbFetch,
      now: Date.now,
      blockedUntil: blockedUntil(),
      extraHeaders: extraHeaders(),
      stillActive: () => active()?.token === a.token,
    });
    setBlockedUntil(r.blockedUntil);
    if (r.stopped === 'unauthorized') lbStore.setState({ rejected: true });
    else if (r.sent) lbStore.setState({ rejected: false });
  } catch (e) {
    console.warn('[listenbrainz] flush failed', errorMessage(e));
  } finally {
    if (flushingSince === mine) flushingSince = 0;
  }
}

let startedSync = false;

export function startListenBrainz(): void {
  if (startedSync) return;
  startedSync = true;
  void flushListens();
  AppState.addEventListener('change', (s) => {
    if (s === 'active') void flushListens();
  });
}
