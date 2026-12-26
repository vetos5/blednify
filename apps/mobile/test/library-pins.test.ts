import { expect, test } from 'bun:test';
import { libraryPinKey, toggleLibraryPin, type LibraryPin } from '../src/core/library-pins-pure';

test('six pins fit and removing a pin frees its slot', () => {
  const create = (id: string): LibraryPin => ({ id, title: 'Album ' + id, kind: 'album', origin: 'local', scope: '' });
  const pins = Array.from({ length: 6 }, (_, i) => create(String(i)));
  expect(toggleLibraryPin(pins, create('6'))).toBeNull();
  const remaining = toggleLibraryPin(pins, { ...pins[0], title: 'Renamed' })!;
  expect(remaining).toEqual(pins.slice(1));
  expect(toggleLibraryPin(remaining, create('6'))).toHaveLength(6);
  expect(libraryPinKey({ ...pins[0], origin: 'remote', scope: 'one' })).not.toBe(libraryPinKey({ ...pins[0], origin: 'remote', scope: 'two' }));
});
