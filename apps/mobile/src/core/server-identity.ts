/**
 * Which Subsonic server (and login) a saved row came from. Two Subsonic servers (Navidrome and Codetta, or one server under two
 * usernames) make ids of the same shape, so the id alone can't say whose a song is after a switch. The identity is a short
 * stable hash of the normalised address plus the username: never the password, token or salt, so it is safe to keep in rows
 * and in the open. A row carries it as `srv` (core/types.ts); rows from before have none and fall back to the id's shape.
 */
import { normalizeServerUrl } from './hosts';
import { md5 } from './md5';
import { getServerBase, getSubsonic } from './settings';

/** Scheme and host are case-insensitive; the path is not. A trailing slash never matters. */
const normaliseBase = (base: string): string => {
  const u = base.trim().replace(/\/+$/, '');
  const m = /^([a-z][a-z0-9+.-]*:\/\/[^/]*)(.*)$/i.exec(u);
  return m ? m[1]!.toLowerCase() + m[2] : u.toLowerCase();
};

/** Identity of the Subsonic login `user` at `base`. Usernames are compared without case (Navidrome's are). */
export const subsonicIdentity = (base: string, user: string): string =>
  md5(`${normaliseBase(base)}\n${user.trim().toLowerCase()}`).slice(0, 16);

/** The identity of the saved server when it is a Subsonic one; null on Blednify and Jellyfin (which are told apart by kind). */
export function currentSubsonicIdentity(): string | null {
  const auth = getSubsonic();
  return auth ? subsonicIdentity(getServerBase(), auth.user) : null;
}

/** The same from a settings snapshot, for subscribers that compare the state before and after a change. */
export const identityOfSettings = (s: { serverKind?: string; serverUrl: string; subsonic?: { user: string } | null }): string | null =>
  s.serverKind === 'subsonic' && s.subsonic ? subsonicIdentity(normalizeServerUrl(s.serverUrl), s.subsonic.user) : null;
