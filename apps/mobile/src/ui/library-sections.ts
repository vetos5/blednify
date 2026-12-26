import type { LibraryFilter } from './nav';
import { msg } from '@/i18n';

// The Library's sections and which one to show, kept free of React so it can be tested.

export type LibrarySection = LibraryFilter;

/** Where the last section is remembered (phones only). */
export const LIBRARY_SECTION_KEY = 'library.section';

const ALL: readonly { key: LibrarySection; label: string }[] = [
  { key: 'playlists', label: msg('Playlists') },
  { key: 'recents', label: msg('Recents') },
  { key: 'albums', label: msg('Albums') },
  { key: 'artists', label: msg('Artists') },
  { key: 'songs', label: msg('Songs') },
  { key: 'liked', label: msg('Liked') },
  { key: 'downloaded', label: msg('Downloaded') },
  { key: 'device', label: msg('On this device') },
];

/** Downloaded and On this device need file storage, so the web build has six sections and native eight. */
const NEEDS_FILES: ReadonlySet<LibrarySection> = new Set(['downloaded', 'device']);

export const DEFAULT_SECTION: LibrarySection = 'playlists';

export function sectionsFor(fileStorage: boolean): readonly { key: LibrarySection; label: string }[] {
  return fileStorage ? ALL : ALL.filter((s) => !NEEDS_FILES.has(s.key));
}

/** True for a section this platform has. */
export function isSection(v: unknown, fileStorage: boolean): v is LibrarySection {
  return sectionsFor(fileStorage).some((s) => s.key === v);
}

/**
 * The section to show. A route param (a Home "See all" shortcut, a chip tap) wins; then the remembered one;
 * then Playlists. A value this platform doesn't have (a stored `downloaded` on the web) is skipped, not shown.
 */
export function resolveSection(param: unknown, stored: unknown, fileStorage: boolean): LibrarySection {
  if (isSection(param, fileStorage)) return param;
  if (isSection(stored, fileStorage)) return stored;
  return DEFAULT_SECTION;
}
