/**
 * The engine's volume-normalisation helpers: the Loudness pre-amp, and the lookup of ReplayGain tags for songs saved
 * before the server sent them (likes, playlists). The gain maths is pure in ../normalize-pure.ts; what the engine does
 * with the result (volume, native per-song gains, the sleep fade) stays in engine.ts.
 */
import { apiGet, type ApiTrack } from '../api';
import { ApiError } from '../api-error';
import { LOUDNESS_DB, type Gains } from '../normalize-pure';
import { getServerBase, settingsStore } from '../settings';
import type { AppTrack } from '../types';

const LOOKUP_TIMEOUT_MS = 6_000;

/** The Loudness setting's pre-amp in dB (0 when unset). */
export const preampDb = (): number => LOUDNESS_DB[settingsStore.getState().loudness] ?? 0;

/**
 * Whether a failed tag lookup will fail the same way again, so the song isn't asked about once more: a 4xx that isn't
 * a timeout or a rate limit ("no such song", a song of another server). A network error, a 5xx, a timeout or a rate
 * limit is asked again at the next song change.
 */
export function isFinalLookupError(e: unknown): boolean {
  const status = e instanceof ApiError ? e.status : null;
  return status !== null && status >= 400 && status < 500 && status !== 408 && status !== 429;
}

/**
 * Tags for songs whose saved copy predates them. `ahead` lists the songs worth asking about (the current and the next
 * two), `offline` says the server can't be asked, and `onTags` is called when an answer arrives (the engine
 * recomputes its gain).
 */
export function createGainLookup({ ahead, offline, onTags }: { ahead: () => AppTrack[]; offline: () => boolean; onTags: () => void }) {
  const found = new Map<string, Gains>();
  const asked = new Set<string>();

  /** The song's own tags, else what the lookup found, else the song itself (no tags: plays as it is). */
  const gainsOf = (t: AppTrack): Gains => (t.rgTrackGain !== undefined ? t : (found.get(t.key) ?? t));

  function fetchMissing() {
    if (settingsStore.getState().normalization === 'off' || offline()) return;
    for (const t of ahead()) {
      if (t.origin !== 'remote' || t.rgTrackGain !== undefined || found.has(t.key) || asked.has(t.key)) continue;
      const base = getServerBase();
      if (!base) return;
      asked.add(t.key);
      apiGet<ApiTrack>(base, `/api/tracks/${encodeURIComponent(t.id)}`, undefined, LOOKUP_TIMEOUT_MS)
        .then((a) => {
          found.set(t.key, { rgTrackGain: a.rgTrackGain ?? null, rgTrackPeak: a.rgTrackPeak ?? null, rgAlbumGain: a.rgAlbumGain ?? null, rgAlbumPeak: a.rgAlbumPeak ?? null });
          onTags();
        })
        .catch((e) => {
          if (!isFinalLookupError(e)) asked.delete(t.key);
        });
    }
  }

  return { gainsOf, fetchMissing };
}
