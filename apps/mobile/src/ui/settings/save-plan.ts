// What Save does on the Server card, decided from the fields' values (ui/settings/ServerSection.tsx does the I/O). Pure so it
// is unit-tested (test/save-plan.test.ts).

export type SavePlan =
  /** Show this under the form and save nothing. */
  | { type: 'error'; message: string }
  /** A Subsonic login that is saved already and still matches: keep it, only the address changes. */
  | { type: 'subsonic-keep' }
  /** A new password: check it against the server first, save only if that works. */
  | { type: 'subsonic-test' }
  /** A Blednify server (or none: an empty address goes offline). An empty token is fine: open servers need none. */
  | { type: 'blednify'; url: string; token: string };

export function planSave(input: {
  /** The address, normalised; '' removes the server. */
  url: string;
  /** Why the address can't work, or null. */
  urlProblem: string | null;
  kind: 'blednify' | 'subsonic';
  token: string;
  user: string;
  password: string;
  /** The Subsonic login saved for this server, if there is one. */
  saved: { user: string } | null;
}): SavePlan {
  const { url, kind, token, user, password, saved } = input;
  if (url && input.urlProblem) return { type: 'error', message: input.urlProblem };
  if (url && kind === 'subsonic') {
    if (!password && saved && saved.user === user.trim()) return { type: 'subsonic-keep' };
    if (!user.trim() || !password) return { type: 'error', message: 'Enter the username and password for this server' };
    return { type: 'subsonic-test' };
  }
  return { type: 'blednify', url, token };
}
