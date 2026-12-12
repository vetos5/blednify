// Which Library section shows (ui/library-sections.ts): route param, then remembered, then Playlists.
import { describe, expect, test } from 'bun:test';

import { DEFAULT_SECTION, isSection, resolveSection, sectionsFor } from '../src/ui/library-sections';

describe('sectionsFor', () => {
  test('native has eight sections, in order; the web has the six that need no file storage', () => {
    expect(sectionsFor(true).map((s) => s.key)).toEqual(['playlists', 'recents', 'albums', 'artists', 'songs', 'liked', 'downloaded', 'device']);
    expect(sectionsFor(false).map((s) => s.key)).toEqual(['playlists', 'recents', 'albums', 'artists', 'songs', 'liked']);
  });
  test('labels are what the chips show', () => {
    expect(sectionsFor(true).find((s) => s.key === 'device')?.label).toBe('On this device');
  });
});

describe('isSection', () => {
  test('accepts the platform’s own keys only', () => {
    expect(isSection('liked', true)).toBe(true);
    expect(isSection('device', true)).toBe(true);
    expect(isSection('device', false)).toBe(false);
    expect(isSection('downloaded', false)).toBe(false);
    expect(isSection('nope', true)).toBe(false);
    expect(isSection(undefined, true)).toBe(false);
    expect(isSection(['liked'], true)).toBe(false);
  });
});

describe('resolveSection', () => {
  test('a route param wins over the remembered section', () => {
    expect(resolveSection('recents', 'liked', true)).toBe('recents');
  });
  test('without a param the remembered section shows', () => {
    expect(resolveSection(undefined, 'liked', true)).toBe('liked');
    expect(resolveSection(null, 'device', true)).toBe('device');
  });
  test('with neither it is Playlists', () => {
    expect(resolveSection(undefined, undefined, true)).toBe('playlists');
    expect(DEFAULT_SECTION).toBe('playlists');
  });
  test('an unknown param falls back to the remembered one, an unknown remembered one to Playlists', () => {
    expect(resolveSection('bogus', 'albums', true)).toBe('albums');
    expect(resolveSection('bogus', 'bogus', true)).toBe('playlists');
    expect(resolveSection(['liked', 'songs'], undefined, true)).toBe('playlists');
  });
  test('a section the platform lacks is skipped: a stored Downloaded on the web, a Downloaded shortcut there', () => {
    expect(resolveSection(undefined, 'downloaded', false)).toBe('playlists');
    expect(resolveSection('device', 'songs', false)).toBe('songs');
    expect(resolveSection('device', undefined, false)).toBe('playlists');
    expect(resolveSection(undefined, 'downloaded', true)).toBe('downloaded');
  });
});
