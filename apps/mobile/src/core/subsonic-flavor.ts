/**
 * Which Subsonic server the saved login is: the `type` its ping answers ("navidrome", "gonic", ...). Asked once per
 * address and login and kept, because the player needs it at once (sync) when a song is seeked or loaded part-way:
 * only Navidrome is known to start a converted stream at `timeOffset` (stream-quality-pure.ts `canSeekByOffset`).
 */
import { create } from 'zustand';

import { getServerBase, getSubsonic, kv, settingsStore } from './settings';
import { probeSubsonic } from './subsonic';

const KEY = 'subsonic.flavor';

type Saved = { base: string; user: string; type: string };

function read(): Saved | null {
  try {
    const raw = kv.getString(KEY);
    const v = raw ? (JSON.parse(raw) as Partial<Saved>) : null;
    return v && typeof v.base === 'string' && typeof v.user === 'string' && typeof v.type === 'string' ? (v as Saved) : null;
  } catch {
    return null;
  }
}

/**
 * The saved Subsonic server's type, lower case; null when not asked yet (or the saved server isn't a Subsonic one).
 * '' when the server was asked and its ping gave no type.
 */
export function subsonicFlavor(): string | null {
  const auth = getSubsonic();
  const saved = read();
  return auth && saved && saved.base === getServerBase() && saved.user === auth.user ? saved.type.toLowerCase() : null;
}

/** `subsonicFlavor()` when a Subsonic login is saved, undefined when there is none (the settings screen's view). */
export const savedSubsonicFlavor = (): string | null | undefined => (getSubsonic() ? subsonicFlavor() : undefined);

/**
 * `savedSubsonicFlavor()` as state, for what must change the moment the answer (or the login) does: the settings
 * screen's quality note (read it with `useStore(flavorStore, (s) => s.flavor)`: a plain read in render never re-ran) and
 * the player's seek relay. Refreshed by what changes it: a saved login or address, and `ensureSubsonicFlavor`'s answer.
 */
export const flavorStore = create<{ flavor: string | null | undefined }>(() => ({ flavor: savedSubsonicFlavor() }));

/** Re-read the saved answer into `flavorStore` (a no-op when it is the same). */
export function refreshFlavor() {
  const flavor = savedSubsonicFlavor();
  if (flavor !== flavorStore.getState().flavor) flavorStore.setState({ flavor });
}

settingsStore.subscribe((s, prev) => {
  if (s.subsonic !== prev.subsonic || s.serverUrl !== prev.serverUrl) refreshFlavor();
});

let asking: Promise<void> | null = null;

/** Learns the type of the saved Subsonic server (one ping) unless it is known; never throws. */
export function ensureSubsonicFlavor(): Promise<void> {
  const auth = getSubsonic();
  const base = getServerBase();
  if (!auth || !base || subsonicFlavor() !== null) return Promise.resolve();
  asking ??= probeSubsonic(base, auth)
    .then((r) => {
      // The login may have changed while the ping was out: keep the answer only for the server it was asked of.
      // An answer without a type is kept too ('' keeps the guard on): only a ping that failed leaves it unasked.
      if (r.isSubsonic && !r.error && getServerBase() === base && getSubsonic()?.user === auth.user) {
        kv.set(KEY, JSON.stringify({ base, user: auth.user, type: r.type ?? '' } satisfies Saved));
        refreshFlavor();
      }
    })
    .catch(() => undefined)
    .finally(() => {
      asking = null;
    });
  return asking;
}
