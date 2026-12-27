import { getRandomBytes } from 'expo-crypto';
import { create, useStore } from 'zustand';

import { nowPlayingBody, nowPlayingStep, statusCode, type NowPlayingSong, type Told } from './now-playing-pure';
import { playerStore, progressStore } from './player/store';
import { SECRET_KEYS, secrets } from './secrets';
import { serverFetch } from './server-route';
import { getServerBase, isBlednifyServer, settingsStore } from './settings';
import { errorMessage } from './util';

/**
 * Opt-in "what I'm playing" for a program on the user's computer (tools/discord): while it is on, a Blednify server is
 * told the current song, which it keeps in memory only. The random status key is the switch: made when the setting is
 * turned on, forgotten when it is turned off, so an old code stops working. Runs on the player's own ticks, because JS
 * timers may not run in the background on Android; a missed "paused" ends by itself on the server.
 */

const TIMEOUT_MS = 10_000;
const RETRY_MS = 15_000;

type State = { key: string | null; problem: string | null };
const store = create<State>(() => ({ key: secrets.get(SECRET_KEYS.statusKey) || null, problem: null }));

let told: Told = null;
let busy = false;
let retryAt = 0;
let stop: (() => void) | null = null;

async function request(key: string, body: object | null): Promise<number> {
  const headers: Record<string, string> = { 'X-Status-Key': key };
  const token = settingsStore.getState().accessToken;
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers['Content-Type'] = 'application/json';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await serverFetch(`${getServerBase()}/api/now-playing`, {
      method: body ? 'PUT' : 'DELETE',
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
      credentials: 'include',
    });
    return res.status;
  } finally {
    clearTimeout(timer);
  }
}

function currentSong(): NowPlayingSong | null {
  const { current } = playerStore.getState();
  return current && { ...current, durationMs: current.durationMs || progressStore.getState().durationMs };
}

function check(): void {
  const { key } = store.getState();
  const now = Date.now();
  if (!key || busy || now < retryAt || !getServerBase() || !isBlednifyServer()) return;
  const song = currentSong();
  const { positionMs } = progressStore.getState();
  const step = nowPlayingStep(told, song, playerStore.getState().isPlaying, positionMs, now);
  if (!step) return;
  busy = true;
  const put = step === 'put' && song;
  const next: Told = put ? { key: song.key, startedAt: now - positionMs } : null;
  request(key, put ? nowPlayingBody(song, positionMs) : null)
    .then((status) => {
      if (store.getState().key !== key) return;
      if (status < 300) {
        told = next;
        store.setState({ problem: null });
        return;
      }
      retryAt = Date.now() + RETRY_MS;
      store.setState({
        problem: status === 404 ? 'Update your server: this one can’t pass the song on yet.'
          : status === 401 ? 'The server didn’t accept your access token.' : `The server answered ${status}.`,
      });
    })
    .catch((e: unknown) => {
      retryAt = Date.now() + RETRY_MS;
      console.warn('[now-playing] update failed', errorMessage(e));
    })
    .finally(() => {
      busy = false;
      // The song may have changed or paused meanwhile, and a paused player has no more ticks.
      check();
    });
}

function listen(): void {
  if (stop) return;
  const offs = [
    playerStore.subscribe((s, prev) => {
      if (s.current !== prev.current || s.isPlaying !== prev.isPlaying) check();
    }),
    progressStore.subscribe(check),
    settingsStore.subscribe((s, prev) => {
      if (s.serverUrl === prev.serverUrl && s.serverKind === prev.serverKind && s.accessToken === prev.accessToken) return;
      told = null;
      retryAt = 0;
      store.setState({ problem: null });
      check();
    }),
  ];
  stop = () => offs.forEach((off) => off());
  check();
}

export function startNowPlaying(): void {
  if (store.getState().key) listen();
}

const newKey = (): string => Array.from(getRandomBytes(32), (b) => b.toString(16).padStart(2, '0')).join('');

export function setNowPlayingShared(on: boolean): void {
  const old = store.getState().key;
  if (on === !!old) return;
  const key = on ? newKey() : null;
  secrets.set(SECRET_KEYS.statusKey, key);
  store.setState({ key, problem: null });
  told = null;
  retryAt = 0;
  if (on) return listen();
  stop?.();
  stop = null;
  if (old && getServerBase() && isBlednifyServer()) void request(old, null).catch(() => {});
}

/** The code for the computer (null while off), and why the server isn't taking the song, if it isn't. */
export function useNowPlayingShare(): { on: boolean; code: string | null; problem: string | null } {
  const key = useStore(store, (s) => s.key);
  const problem = useStore(store, (s) => s.problem);
  const server = useStore(settingsStore, (s) => s.serverUrl);
  return { on: !!key, code: key && server ? statusCode(server, key) : null, problem };
}
