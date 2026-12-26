/**
 * "Address at home": a second address of the same server. The main address stays its identity (ids, caches, queue and
 * downloads are keyed on it); only where a request goes changes. These are the rules for when the home one may be used.
 */
import { isLocalHost, normalizeServerUrl } from './hosts';
import type { ServerKind } from './settings';
import type { NetKind } from './stream-quality-pure';
import { t } from '@/i18n';

/**
 * How the server at home proves it is the same one: `instance` — it answers with the pinned public ID; `challenge` —
 * it signs a fresh nonce with the home key (Blednify over http); `ping` — nothing to compare, it only answers like a
 * Subsonic server.
 */
export type HomeCheck = 'instance' | 'challenge' | 'ping';

export type HomeRoute = { main: string; home: string; kind: ServerKind; check: HomeCheck; identity: string };

export const INSTANCE_PATH = '/.well-known/blednify-instance';
export const CHALLENGE_PATH = '/.well-known/blednify-home';
export const HOME_KEY_PATH = '/api/home-key';
export const SUBSONIC_PING_PATH = '/rest/ping.view?f=json&v=1.16.1&c=blednify';

export const isPlainHttp = (address: string): boolean => /^http:\/\//i.test(address);

/** The home address in its stored form, or null when it can't be one: bad URL, credentials, a query, or http:// to a public host. */
export function homeBase(address: string): string | null {
  try {
    const normalized = normalizeServerUrl(address);
    if (!/^https?:\/\/[^/@?#\\\s]+(?:\/[^?#\\\s]*)?$/i.test(normalized)) return null;
    const url = new URL(normalized);
    if (url.username || url.password || url.search || url.hash) return null;
    const href = url.href.replace(/\/+$/, '');
    return url.protocol === 'https:' || isLocalHost(href) ? href : null;
  } catch {
    return null;
  }
}

/** Why `home` can't be saved next to `main`; null when it can. */
export function homeProblem(main: string, home: string): string | null {
  const base = homeBase(home);
  if (!base) {
    return isPlainHttp(normalizeServerUrl(home))
      ? t('http:// works only for an address on your home network, like http://192.168.1.10. Use https:// for others.')
      : t('Check the address at home.');
  }
  return base === homeBase(main) || base === main ? t('The address at home is the same as the main one. Leave it empty.') : null;
}

/** http:// without a challenge: the person has to accept that another network could have a device at that address. */
export const needsConfirmation = (kind: ServerKind, home: string): boolean => kind !== 'blednify' && isPlainHttp(home);

/** Whether the home address may be tried at all on this network. */
export function homeAllowed(route: HomeRoute, network: NetKind): boolean {
  if (!isPlainHttp(route.home)) return true;
  if (!isLocalHost(route.home)) return false;
  if (route.check === 'challenge') return route.kind === 'blednify';
  // Nothing proves who answers: never on mobile data, nor on a network of unknown kind.
  return route.kind !== 'blednify' && network === 'wifi';
}

/** A route read back from storage; anything odd is no route. */
export function parseRoute(json: string | undefined | null): HomeRoute | null {
  try {
    const v = JSON.parse(json ?? 'null') as HomeRoute | null;
    if (!v || typeof v.main !== 'string' || typeof v.home !== 'string' || typeof v.identity !== 'string') return null;
    if (homeBase(v.home) !== v.home || !['blednify', 'subsonic', 'jellyfin'].includes(v.kind)) return null;
    if (v.check === 'instance') return /^[a-f0-9]{32}$/.test(v.identity) ? v : null;
    return v.check === 'challenge' || v.check === 'ping' ? v : null;
  } catch {
    return null;
  }
}

/** Where a server says its ID. */
export const identityPath = (kind: ServerKind): string => (kind === 'jellyfin' ? '/System/Info/Public' : INSTANCE_PATH);

export function probeIdentity(kind: ServerKind, data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const id =
    kind === 'jellyfin'
      ? 'ProductName' in data && data.ProductName === 'Jellyfin Server' && 'Id' in data ? data.Id : null
      : 'instanceId' in data ? data.instanceId : null;
  return typeof id === 'string' && /^[a-f0-9]{32}$/i.test(id) ? id.toLowerCase() : null;
}

/** A Subsonic server answers a ping without credentials with its usual envelope (and an error inside). */
export function isSubsonicPing(data: unknown): boolean {
  const envelope = data && typeof data === 'object' && 'subsonic-response' in data ? data['subsonic-response'] : null;
  return !!envelope && typeof envelope === 'object' && 'status' in envelope && (envelope.status === 'ok' || envelope.status === 'failed');
}

/** What the home key signs: the nonce and the host that was dialled (the Host header the server saw). */
export const challengeMessage = (nonce: string, home: string): string => `blednify-home-v1|${nonce}|${new URL(home).host}`;

/** Preserve the complete path and query, including signatures, and match the base on a path boundary. */
export function routedUrl(url: string, from: string, to: string): string {
  if (!from || !to) return url;
  return url === from || url.startsWith(from + '/') ? to + url.slice(from.length) : url;
}
