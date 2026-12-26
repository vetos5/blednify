import type { Origin } from './types';

export const MAX_LIBRARY_PINS = 6;
export type PinTarget = { kind: 'album' | 'artist' | 'playlist'; origin: Origin; id: string; title: string };
export type LibraryPin = PinTarget & { scope: string };

export const libraryPinKey = (pin: LibraryPin) => JSON.stringify([pin.kind, pin.origin, pin.id, pin.scope]);

/** A null result means there was no room to add the target. Removing it is always allowed. */
export function toggleLibraryPin(pins: LibraryPin[], pin: LibraryPin): LibraryPin[] | null {
  const key = libraryPinKey(pin);
  if (pins.some((item) => libraryPinKey(item) === key)) return pins.filter((item) => libraryPinKey(item) !== key);
  return pins.length < MAX_LIBRARY_PINS ? [...pins, pin] : null;
}

/** A renamed playlist keeps its pin under the new name; a deleted one (`name` null) loses it. */
export function followPinnedPlaylist(pins: LibraryPin[], id: string, name: string | null): LibraryPin[] {
  const is = (pin: LibraryPin) => pin.kind === 'playlist' && pin.origin === 'local' && pin.id === id;
  if (!pins.some((pin) => is(pin) && pin.title !== name)) return pins;
  if (name === null) return pins.filter((pin) => !is(pin));
  return pins.map((pin) => (is(pin) ? { ...pin, title: name } : pin));
}
