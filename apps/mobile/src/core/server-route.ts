/**
 * Which address requests go to (the rules are in server-route-pure.ts). The home address is chosen only after it
 * answered for itself, and dropped at once on a network change. Nothing waits for a probe: requests go to the main
 * address until home has proved itself. No polling.
 */
import { CryptoDigestAlgorithm, digest, getRandomBytes } from 'expo-crypto';
import { useSyncExternalStore } from 'react';

import { hexBytes, hmacSha256Hex } from './hmac-pure';
import {
  CHALLENGE_PATH,
  challengeMessage,
  HOME_KEY_PATH,
  homeAllowed,
  homeBase,
  homeProblem,
  identityPath,
  isPlainHttp,
  isSubsonicPing,
  probeIdentity,
  routedUrl,
  SUBSONIC_PING_PATH,
  type HomeRoute,
} from './server-route-pure';
import type { ServerKind } from './settings';
import type { NetKind } from './stream-quality-pure';
import { t } from '@/i18n';

const PROBE_MS = 1800;

type Answer = { status: number; data: unknown } | null;

/** A GET that carries no credential and follows no redirect. null = no answer. */
async function ask(url: string, headers: Record<string, string> = {}): Promise<Answer> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_MS);
  try {
    const { fetch: nativeFetch } = await import('expo/fetch');
    const response = await nativeFetch(url, {
      signal: controller.signal,
      redirect: 'error',
      credentials: 'omit',
      headers: { Accept: 'application/json', 'Cache-Control': 'no-cache', ...headers },
    });
    if (response.url !== url) return null;
    return { status: response.status, data: await response.json().catch(() => null) };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const sha256 = (data: Uint8Array<ArrayBuffer>) => digest(CryptoDigestAlgorithm.SHA256, data);

/** The server at `home` signs a fresh nonce with the home key. */
async function answersChallenge(home: string, key: string): Promise<boolean> {
  if (!/^[a-f0-9]{64}$/.test(key)) return false;
  const nonce = Array.from(getRandomBytes(32), (b) => b.toString(16).padStart(2, '0')).join('');
  const answer = await ask(`${home}${CHALLENGE_PATH}?nonce=${nonce}`);
  const data = answer?.status === 200 ? answer.data : null;
  if (!data || typeof data !== 'object' || !('proof' in data)) return false;
  return data.proof === (await hmacSha256Hex(sha256, hexBytes(key), challengeMessage(nonce, home)));
}

async function identityOf(base: string, kind: ServerKind): Promise<{ reached: boolean; id: string | null }> {
  const answer = await ask(base + identityPath(kind));
  return { reached: !!answer, id: answer?.status === 200 ? probeIdentity(kind, answer.data) : null };
}

const pings = async (base: string): Promise<boolean> => isSubsonicPing((await ask(base + SUBSONIC_PING_PATH))?.data);

/** Whether the server now at the home address is the one that was saved. */
async function provesItself(route: HomeRoute, key: string): Promise<boolean> {
  if (route.check === 'challenge') return answersChallenge(route.home, key);
  if (route.check === 'ping') return pings(route.home);
  return (await identityOf(route.home, route.kind)).id === route.identity;
}

export type VerifiedHome = { route: HomeRoute; key: string };

/** Checks a home address before it is saved; `token` is the main address's listen token (Blednify over http). */
export async function verifyHomeRoute(main: string, home: string, kind: ServerKind, token = ''): Promise<VerifiedHome> {
  const problem = homeProblem(main, home);
  if (problem) throw new Error(problem);
  const base = homeBase(home)!;
  const route = (check: HomeRoute['check'], identity = ''): HomeRoute => ({ main, home: base, kind, check, identity });
  const away = t('Couldn’t reach your server at the address at home. Save while you are on your home network.');

  if (kind === 'blednify' && isPlainHttp(base)) {
    const answer = await ask(main + HOME_KEY_PATH, token ? { Authorization: `Bearer ${token}` } : {});
    if (!answer) throw new Error(t('Couldn’t reach the main address. It is needed to set up the address at home.'));
    if (answer.status === 404) throw new Error(t('Update your Blednify server to use an http:// address at home.'));
    const key = answer.data && typeof answer.data === 'object' && 'key' in answer.data ? answer.data.key : null;
    if (answer.status !== 200 || typeof key !== 'string') throw new Error(t('The main address didn’t accept the access token.'));
    if (!(await answersChallenge(base, key))) {
      throw new Error(t('The address at home didn’t prove it is your server. Check it, and save while you are on your home network.'));
    }
    return { route: route('challenge'), key };
  }

  if (kind === 'subsonic') {
    const [a, b] = await Promise.all([identityOf(main, kind), identityOf(base, kind)]);
    if (a.id && b.id) {
      if (a.id !== b.id) throw new Error(t('The two addresses give different server IDs.'));
      return { route: route('instance', a.id), key: '' };
    }
    if (!(await pings(base))) throw new Error(b.reached ? t('The address at home doesn’t answer like a Subsonic server.') : away);
    return { route: route('ping'), key: '' };
  }

  const [a, b] = await Promise.all([identityOf(main, kind), identityOf(base, kind)]);
  if (!b.reached) throw new Error(away);
  if (!a.id || a.id !== b.id) {
    throw new Error(
      kind === 'jellyfin'
        ? t('Both addresses must reach the same Jellyfin server.')
        : t('Both addresses must reach the same, up-to-date Blednify server.'),
    );
  }
  return { route: route('instance', a.id), key: '' };
}

let configuration: { canonical: string; route: HomeRoute; key: string } | null = null;
let active = '';
let network: NetKind = 'unknown';
let revision = 0;
/** The home address failed a real request: not used again until the network changes or the main one fails too. */
let failureChecked = false;
let checking: Promise<void> | null = null;
const listeners = new Set<() => void>();
const settledListeners = new Set<() => void>();

function select(home: string) {
  if (active === home) return;
  active = home;
  for (const listener of listeners) listener();
}

/** `keep`: the current choice stands while the check runs (nothing says the network changed). */
function check({ keep = false, excludeHome = false } = {}): Promise<void> {
  const attempt = ++revision;
  const config = configuration;
  // Revoked synchronously: after a network change the same address may be another machine.
  if (!keep) select('');
  if (!config || excludeHome || !homeAllowed(config.route, network)) {
    select('');
    checking = null;
    return Promise.resolve().then(settle);
  }
  const work: Promise<void> = provesItself(config.route, config.key)
    .catch(() => false)
    .then((ok) => {
      if (attempt !== revision) return;
      checking = null;
      select(ok ? config.route.home : '');
      settle();
    });
  checking = work;
  return work;
}

function settle() {
  for (const listener of settledListeners) listener();
}

export function configureServerRoute(canonical: string, route: HomeRoute | null, key = ''): Promise<void> {
  configuration = route && route.main === canonical && homeBase(route.home) === route.home ? { canonical, route, key } : null;
  failureChecked = false;
  return check();
}

/** Start, network change, back to the foreground. */
export function recheckServerRoute(options: { keep?: boolean } = {}): Promise<void> {
  failureChecked = false;
  return check(options);
}

export function setRouteNetwork(kind: NetKind): void {
  network = kind;
}

const subscribe = (set: Set<() => void>) => (fn: () => void): (() => void) => {
  set.add(fn);
  return () => void set.delete(fn);
};
/** The address in use changed (also the moment it is revoked, before the new check answers). */
export const onServerRouteChange = subscribe(listeners);
/** A check finished: what is in use now is the answer. */
export const onServerRouteSettled = subscribe(settledListeners);

export const waitForServerRoute = () => checking ?? Promise.resolve();
export const useActiveHome = () => useSyncExternalStore(onServerRouteChange, () => active, () => '');
export const serverRequestUrl = (url: string): string => (configuration ? routedUrl(url, configuration.canonical, active) : url);
export const canonicalServerUrl = (url: string): string => (configuration ? routedUrl(url, configuration.route.home, configuration.canonical) : url);
export const currentRequestUrl = (url: string): string => serverRequestUrl(canonicalServerUrl(url));

export function serverConnectionFailed(url: string): Promise<void> {
  if (!configuration) return Promise.resolve();
  const { canonical, route } = configuration;
  if (routedUrl(url, route.home, canonical) !== url) {
    if (!active) return waitForServerRoute();
    failureChecked = false;
    return check({ excludeHome: true });
  }
  if (url !== canonical && !url.startsWith(canonical + '/')) return Promise.resolve();
  if (active) return Promise.resolve();
  if (checking) return checking;
  if (failureChecked) return Promise.resolve();
  failureChecked = true;
  return check();
}

/** Resolve at the call site. Only retry reads when a connection failure selected the other route. */
async function requestServer(url: string | URL | Request, init: RequestInit | undefined, retryReads: boolean): Promise<Response> {
  const config = configuration;
  if (typeof url !== 'string' || !config || !(url === config.canonical || url.startsWith(config.canonical + '/'))) return fetch(url, init);

  const destination = () => (configuration === config ? serverRequestUrl(url) : url);
  const request = async (target: string) => {
    if (target === url) return fetch(url, init);
    const { fetch: nativeFetch } = await import('expo/fetch');
    // A network or app-state event can revoke the route during the import.
    if (destination() !== target) return fetch(url, init);
    return nativeFetch(target, { ...init, redirect: 'error', credentials: 'omit' } as Parameters<typeof nativeFetch>[1]) as unknown as Promise<Response>;
  };
  const initial = destination();
  try {
    const result = await request(initial);
    if (configuration === config && initial === url && result.ok) failureChecked = false;
    return result;
  } catch (error) {
    // The caller gave up; a timeout reports itself through `serverConnectionFailed` (api.ts).
    if (init?.signal?.aborted) throw error;
    const recovery = serverConnectionFailed(initial);
    if (!retryReads || (init?.method && init.method !== 'GET' && init.method !== 'HEAD')) throw error;
    await recovery;
    const replacement = destination();
    if (replacement === initial) throw error;
    return request(replacement);
  }
}

export const serverFetch: typeof fetch = (url, init) => requestServer(url, init, true);
// Subsonic uses GET for mutations too. Retrying those belongs to the likes/scrobbles queue.
export const serverFetchOnce: typeof fetch = (url, init) => requestServer(url, init, false);
