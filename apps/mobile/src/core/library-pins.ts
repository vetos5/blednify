import { create, useStore } from 'zustand';

import { followPinnedPlaylist, libraryPinKey, MAX_LIBRARY_PINS, toggleLibraryPin, type LibraryPin, type PinTarget } from './library-pins-pure';
import { kv } from './settings';

const KEY = 'library.pins';

function readPins(): LibraryPin[] {
  try {
    const entries: unknown = JSON.parse(kv.getString(KEY) ?? '[]');
    if (!Array.isArray(entries)) return [];
    return entries.filter((p): p is LibraryPin =>
      p && ['album', 'artist', 'playlist'].includes(p.kind) && ['local', 'remote'].includes(p.origin) &&
      typeof p.id === 'string' && typeof p.title === 'string' && typeof p.scope === 'string',
    ).slice(0, MAX_LIBRARY_PINS);
  } catch {
    return [];
  }
}

const pinsStore = create<{ pins: LibraryPin[] }>(() => ({ pins: readPins() }));

export function useLibraryPins() {
  return useStore(pinsStore, (state) => state.pins);
}

export function togglePin(target: PinTarget, scope: string): 'pinned' | 'removed' | 'full' {
  const pin = { ...target, scope: target.origin === 'remote' ? scope : '' };
  const { pins } = pinsStore.getState();
  const next = toggleLibraryPin(pins, pin);
  if (!next) return 'full';
  kv.set(KEY, JSON.stringify(next));
  pinsStore.setState({ pins: next });
  return next.length > pins.length ? 'pinned' : 'removed';
}

export function removePin(pin: LibraryPin) {
  const key = libraryPinKey(pin);
  const next = pinsStore.getState().pins.filter((item) => libraryPinKey(item) !== key);
  kv.set(KEY, JSON.stringify(next));
  pinsStore.setState({ pins: next });
}

/** Called wherever a playlist on this phone is renamed or deleted (`name` null), by the user or by library sync. */
export function followPlaylistPin(id: string, name: string | null) {
  const { pins } = pinsStore.getState();
  const next = followPinnedPlaylist(pins, id, name);
  if (next === pins) return;
  kv.set(KEY, JSON.stringify(next));
  pinsStore.setState({ pins: next });
}
