/** Cover colors, sampled once per cover and kept in `kv` (the newest MAX_CACHED_COVERS). */
import { useEffect } from 'react';
import { create, useStore } from 'zustand';

import { coverKey, extractCoverColors, parseColorCache, rememberColors, type CoverColors } from './cover-palette-pure';
import { sampleCover } from './cover-sample';
import { kv } from './settings';

export type { CoverColors };

const KEY = 'cover.colors.v1';
/** Sampling waits this long, so it never lands on the first frames of a transition or a skip. */
const DELAY_MS = 120;

let saved = parseColorCache(kv.getString(KEY));
/** A null entry: the cover could not be read. Kept in memory only, so the next launch tries again. */
const store = create<Record<string, CoverColors | null>>(() => Object.fromEntries(saved));
const pending = new Set<string>();

function request(uri: string, key: string): void {
  if (pending.has(key) || store.getState()[key] !== undefined) return;
  pending.add(key);
  setTimeout(() => {
    sampleCover(uri)
      .then(({ data, width, height }) => extractCoverColors(data, width, height))
      .catch(() => null)
      .then((colors) => {
        pending.delete(key);
        store.setState({ [key]: colors });
        if (!colors) return;
        saved = rememberColors(saved, key, colors);
        kv.set(KEY, JSON.stringify(saved));
      });
  }, DELAY_MS);
}

/**
 * The colors of a cover: undefined while they are being read, null when there is no cover or it can't be read.
 * `wanted` false samples nothing.
 */
export function useCoverColors(uri: string | null | undefined, wanted = true): CoverColors | null | undefined {
  const key = uri && wanted ? coverKey(uri) : null;
  const colors = useStore(store, (s) => (key ? s[key] : null));
  useEffect(() => {
    if (uri && key) request(uri, key);
  }, [uri, key]);
  return colors;
}
