/** How the lyrics page looks and behaves, and each song's own timing nudge. */
import { create, useStore } from 'zustand';

import { kv } from './settings';

export type LyricsSize = 's' | 'm' | 'l';
export type LyricsAlign = 'left' | 'center';
export type LyricsPrefs = {
  size: LyricsSize;
  align: LyricsAlign;
  /** Blur the lines away from the one being sung. */
  blur: boolean;
  /** Light up the words of songs that only have line times too, at a guessed pace. */
  guessWords: boolean;
  /** Keep the screen on while the lyrics page is open and music plays. */
  keepAwake: boolean;
};

const KEY = 'lyrics.prefs.v1';
const OFFSETS_KEY = 'lyrics.offsets.v1';
/** Songs whose nudge is kept; the oldest change goes first. */
const MAX_OFFSETS = 500;
export const NUDGE_MS = 500;
const MAX_NUDGE_MS = 15_000;

function read<T extends object>(key: string, fallback: T): T {
  try {
    return { ...fallback, ...(JSON.parse(kv.getString(key) ?? '{}') as Partial<T>) };
  } catch {
    return fallback;
  }
}

const prefs = create<LyricsPrefs>(() => read<LyricsPrefs>(KEY, { size: 'm', align: 'left', blur: false, guessWords: true, keepAwake: true }));
const offsets = create<Record<string, number>>(() => read<Record<string, number>>(OFFSETS_KEY, {}));

export function setLyricsPrefs(patch: Partial<LyricsPrefs>): void {
  prefs.setState(patch);
  kv.set(KEY, JSON.stringify(prefs.getState()));
}

export function useLyricsPrefs<T>(selector: (p: LyricsPrefs) => T): T {
  return useStore(prefs, selector);
}

/** Positive: the lyrics come later than the file says. */
export function useLyricsOffset(trackKey: string | undefined): number {
  return useStore(offsets, (s) => (trackKey ? (s[trackKey] ?? 0) : 0));
}

export function nudgeLyrics(trackKey: string, byMs: number): void {
  const { [trackKey]: old = 0, ...rest } = offsets.getState();
  const next = Math.max(-MAX_NUDGE_MS, Math.min(MAX_NUDGE_MS, old + byMs));
  const entries = Object.entries(rest).slice(-(MAX_OFFSETS - 1));
  if (next) entries.push([trackKey, next]);
  const all = Object.fromEntries(entries);
  offsets.setState(all, true);
  kv.set(OFFSETS_KEY, JSON.stringify(all));
}
