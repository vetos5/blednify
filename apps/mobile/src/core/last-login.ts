// Pure (no native imports) so it is unit-tested (test/last-login.test.ts).
//
// Only one server is saved, so saving a Blednify server drops a Navidrome / Codetta / Jellyfin login and the other way round.
// To spare retyping when you come back to it, the address and username of the login that was left are remembered (plain
// storage is fine for those two: the app's `subsonic.flavor` entry holds the same). Never the password, the token or the
// salt: they stay in the secret store and a returning login must type its password again.

import type { ServerKind } from './settings';

export type RemoteKind = Exclude<ServerKind, 'blednify'>;
export type LastLogin = { url: string; user: string };
export type LastLogins = Partial<Record<RemoteKind, LastLogin>>;

const isRemote = (k: ServerKind): k is RemoteKind => k === 'subsonic' || k === 'jellyfin';

/** What was stored: only an address and a username per remote kind, whatever else the text holds. */
export function parseLastLogins(raw: string | null | undefined): LastLogins {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as Record<string, { url?: unknown; user?: unknown } | null> | null;
    const out: LastLogins = {};
    for (const kind of ['subsonic', 'jellyfin'] as const) {
      const e = v?.[kind];
      if (e && typeof e.url === 'string' && typeof e.user === 'string' && e.url && e.user) out[kind] = { url: e.url, user: e.user };
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * The remembered logins after the saved server changes from `leaving` (what is saved now) to `to`. The login being left
 * is remembered when it is a remote one and the kind changes; a kind that is saved again is no longer "left"; removing the
 * server altogether (no address) forgets everything.
 */
export function nextLastLogins(prev: LastLogins, leaving: { kind: ServerKind; url: string; user: string }, to: { kind: ServerKind; url: string }): LastLogins {
  if (!to.url.trim()) return {};
  const next: LastLogins = { ...prev };
  if (isRemote(leaving.kind) && leaving.kind !== to.kind && leaving.url && leaving.user) next[leaving.kind] = { url: leaving.url, user: leaving.user };
  if (isRemote(to.kind)) delete next[to.kind];
  return next;
}
