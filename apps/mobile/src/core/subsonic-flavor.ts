/**
 * Which Subsonic server the saved login is, and what it can do that the player needs at once (sync) when a song is seeked
 * or loaded part-way: the `type` its ping answers ("navidrome", "gonic", "codetta", ...) and its OpenSubsonic extensions
 * (`getOpenSubsonicExtensions`). A converted stream can be started at a place (`timeOffset`, stream-quality-pure.ts
 * `canSeekByOffset`) on Navidrome (probed) and on any server that lists the `transcodeOffset` extension (Codetta, probed).
 * Both are asked once per address and login and kept.
 */
import { create } from 'zustand';

import { getServerBase, getSubsonic, kv, settingsStore } from './settings';
import { probeSubsonic, subsonicExtensions } from './subsonic';

const KEY = 'subsonic.flavor';

/** The extension that says a converted stream can be started at `timeOffset`. */
export const OFFSET_EXTENSION = 'transcodeOffset';

type Saved = { base: string; user: string; type: string; ext?: string[] };

function read(): Saved | null {
  try {
    const raw = kv.getString(KEY);
    const v = raw ? (JSON.parse(raw) as Partial<Saved>) : null;
    if (!v || typeof v.base !== 'string' || typeof v.user !== 'string' || typeof v.type !== 'string') return null;
    const ext = Array.isArray(v.ext) ? v.ext.filter((e): e is string => typeof e === 'string') : undefined;
    return { base: v.base, user: v.user, type: v.type, ext };
  } catch {
    return null;
  }
}

/**
 * What was learnt about the saved login's server, once it is all known: the type, and for any server but Navidrome (which is
 * known to start a stream at an offset) its extensions too. An answer saved before extensions were asked is not complete.
 */
function known(): Saved | null {
  const auth = getSubsonic();
  const saved = read();
  if (!auth || !saved || saved.base !== getServerBase() || saved.user !== auth.user) return null;
  return saved.type.toLowerCase() === 'navidrome' || saved.ext ? saved : null;
}

/**
 * The saved Subsonic server's type, lower case; null when not asked yet (or the saved server isn't a Subsonic one).
 * '' when the server was asked and its ping gave no type.
 */
export function subsonicFlavor(): string | null {
  return known()?.type.toLowerCase() ?? null;
}

/** Whether the saved Subsonic server starts a converted stream at `timeOffset`: Navidrome, or one that lists `transcodeOffset`. False until known. */
export function subsonicSeeksByOffset(): boolean {
  const k = known();
  return !!k && (k.type.toLowerCase() === 'navidrome' || !!k.ext?.includes(OFFSET_EXTENSION));
}

/** `subsonicFlavor()` when a Subsonic login is saved, undefined when there is none (the settings screen's view). */
export const savedSubsonicFlavor = (): string | null | undefined => (getSubsonic() ? subsonicFlavor() : undefined);

/**
 * What `ensureSubsonicFlavor` learnt, as state, for what must change the moment the answer (or the login) does: the settings
 * screen's quality note (read it with `useStore(flavorStore, (s) => s.flavor)`: a plain read in render never re-ran) and
 * the player's seek relay. Refreshed by what changes it: a saved login or address, and `ensureSubsonicFlavor`'s answer.
 * `byOffset` is `subsonicSeeksByOffset()`.
 */
export const flavorStore = create<{ flavor: string | null | undefined; byOffset: boolean }>(() => ({
  flavor: savedSubsonicFlavor(),
  byOffset: subsonicSeeksByOffset(),
}));

/** Re-read the saved answer into `flavorStore` (a no-op when it is the same). */
export function refreshFlavor() {
  const flavor = savedSubsonicFlavor();
  const byOffset = subsonicSeeksByOffset();
  const s = flavorStore.getState();
  if (flavor !== s.flavor || byOffset !== s.byOffset) flavorStore.setState({ flavor, byOffset });
}

settingsStore.subscribe((s, prev) => {
  if (s.subsonic !== prev.subsonic || s.serverUrl !== prev.serverUrl) refreshFlavor();
});

let asking: Promise<void> | null = null;

/**
 * Learns the type and extensions of the saved Subsonic server (a ping, and for a server that isn't Navidrome one more call)
 * unless they are known; never throws. A failed call leaves it unasked, so the next start or login change tries again and
 * meanwhile a converted stream is treated as one that can't be started at a place.
 */
export function ensureSubsonicFlavor(): Promise<void> {
  const auth = getSubsonic();
  const base = getServerBase();
  if (!auth || !base || known() !== null) return Promise.resolve();
  asking ??= probeSubsonic(base, auth)
    .then(async (r) => {
      if (!r.isSubsonic || r.error) return;
      const type = r.type ?? '';
      const ext = type.toLowerCase() === 'navidrome' ? undefined : await subsonicExtensions(base, auth);
      if (ext === null) return;
      // The login may have changed while the calls were out: keep the answer only for the server it was asked of.
      // An answer without a type is kept too ('' keeps the guard on): only a call that failed leaves it unasked.
      if (getServerBase() === base && getSubsonic()?.user === auth.user) {
        kv.set(KEY, JSON.stringify({ base, user: auth.user, type, ...(ext ? { ext } : null) } satisfies Saved));
        refreshFlavor();
      }
    })
    .catch(() => undefined)
    .finally(() => {
      asking = null;
    });
  return asking;
}
