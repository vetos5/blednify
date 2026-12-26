// What Save does on the Server card, decided from the fields' values (ui/settings/ServerSection.tsx does the I/O). Pure so it
// is unit-tested (test/save-plan.test.ts).

import type { LastLogins } from '@/core/last-login';
import { t } from '@/i18n';

export type SavePlan =
  /** Show this under the form and save nothing. */
  | { type: 'error'; message: string }
  /** A Navidrome/Subsonic or Jellyfin login that is saved already and still matches: keep it, only the address changes. */
  | { type: 'login-keep' }
  /** A new password: check it against the server first, save only if that works. */
  | { type: 'login-test' }
  /** A Blednify server (or none: an empty address goes offline). An empty token is fine: open servers need none. */
  | { type: 'blednify'; url: string; token: string };

export function planSave(input: {
  /** The address, normalised; '' removes the server. */
  url: string;
  /** Why the address can't work, or null. */
  urlProblem: string | null;
  kind: 'blednify' | 'subsonic' | 'jellyfin';
  token: string;
  user: string;
  password: string;
  /** The login saved for this server (of the same kind as `kind`), if there is one. */
  saved: { user: string } | null;
}): SavePlan {
  const { url, kind, token, user, password, saved } = input;
  if (url && input.urlProblem) return { type: 'error', message: input.urlProblem };
  if (url && kind !== 'blednify') {
    if (!password && saved && saved.user === user.trim()) return { type: 'login-keep' };
    if (!user.trim() || !password) return { type: 'error', message: t('Enter the username and password for this server') };
    return { type: 'login-test' };
  }
  return { type: 'blednify', url, token };
}

/** A Navidrome/Subsonic or Jellyfin address with no login to go with it (no saved login to keep, and the username or password is empty): Save has nothing to save yet, so it stays disabled. */
export function loginIncomplete(input: Pick<Parameters<typeof planSave>[0], 'url' | 'kind' | 'user' | 'password' | 'saved'>): boolean {
  const { url, kind, user, password, saved } = input;
  if (!url || kind === 'blednify') return false;
  if (!password && saved && saved.user === user.trim()) return false;
  return !user.trim() || !password;
}

type Kind = 'blednify' | 'subsonic' | 'jellyfin';

/**
 * The address and username the Server card shows when the server type changes from `from` to `to`. Only one server is
 * saved (`saved`: its type, address and Navidrome/Jellyfin username), so the card holds the saved server's own values on
 * that type's tab and, on the other remote type's tab, the address and username of that type's login as it was when it was
 * left (`saved.last`, never a different type's), nothing otherwise: a field that still holds what `from` showed untouched
 * (the saved values on the saved type's tab, the remembered ones or empty elsewhere) becomes what `to` shows.
 * Text typed by hand stays, so an address pasted before choosing its type isn't lost. `url` is normalised.
 */
export function fieldsOnKindChange(input: {
  from: Kind;
  to: Kind;
  url: string;
  user: string;
  saved: { kind: Kind; url: string; user: string; last?: LastLogins };
}): { url: string; user: string } {
  const { from, to, saved } = input;
  const shown = (kind: Kind) => {
    if (kind === saved.kind) return { url: saved.url, user: saved.user };
    // A Navidrome / Jellyfin login that was left keeps its address and username (never a different kind's: see last-login.ts).
    const last = kind === 'blednify' ? undefined : saved.last?.[kind];
    return { url: last?.url ?? '', user: last?.user ?? '' };
  };
  const left = shown(from);
  const next = shown(to);
  return {
    url: input.url === left.url ? next.url : input.url,
    user: input.user.trim() === left.user ? next.user : input.user,
  };
}
