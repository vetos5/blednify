/**
 * Sorting and quick-filtering for the Library's lists. Pure, so the rules are unit-tested (test/list-sort.test.ts);
 * the chosen order per list is kept by core settings' kv through useListSort (ui/components/ListSortButton.tsx).
 */

export type TrackSort = 'default' | 'title' | 'artist' | 'album' | 'added';
export type AlbumSort = 'title' | 'artist' | 'year';
export type ArtistSort = 'name' | 'songs';

type TrackLike = { title: string; artist: string; album: string; addedAt: string; trackNumber: number | null; discNumber: number | null };
type AlbumLike = { title: string; artist: string; year: number | null };
type ArtistLike = { name: string; trackCount: number; albumCount?: number };

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
const cmp = (a: string, b: string) => collator.compare(a.trim(), b.trim());

/** Accent-, case- and punctuation-insensitive text for matching ("Beyoncé" finds "beyonce"). */
export function foldText(s: string): string {
  return s.normalize('NFKD').toLowerCase().replace(/\p{M}+/gu, '');
}

/** Songs whose title, artist or album contains every word of `q`. */
export function filterTracks<T extends TrackLike>(tracks: readonly T[], q: string): readonly T[] {
  const words = foldText(q).split(/\s+/).filter(Boolean);
  if (!words.length) return tracks;
  return tracks.filter((t) => {
    const hay = foldText(`${t.title} ${t.artist} ${t.album}`);
    return words.every((w) => hay.includes(w));
  });
}

export function filterAlbums<T extends AlbumLike>(albums: readonly T[], q: string): readonly T[] {
  const words = foldText(q).split(/\s+/).filter(Boolean);
  if (!words.length) return albums;
  return albums.filter((a) => {
    const hay = foldText(`${a.title} ${a.artist}`);
    return words.every((w) => hay.includes(w));
  });
}

/** `default` keeps the list's own order (newest liked first, download order…). Stable: ties keep that order. */
export function sortTracks<T extends TrackLike>(tracks: readonly T[], sort: TrackSort): readonly T[] {
  if (sort === 'default') return tracks;
  const inAlbum = (a: T, b: T) => (a.discNumber ?? 0) - (b.discNumber ?? 0) || (a.trackNumber ?? 0) - (b.trackNumber ?? 0);
  const by: Record<Exclude<TrackSort, 'default'>, (a: T, b: T) => number> = {
    title: (a, b) => cmp(a.title, b.title),
    artist: (a, b) => cmp(a.artist, b.artist) || cmp(a.album, b.album) || inAlbum(a, b),
    album: (a, b) => cmp(a.album, b.album) || inAlbum(a, b),
    // ISO dates compare as strings; songs without one go last.
    added: (a, b) => (b.addedAt || '').localeCompare(a.addedAt || ''),
  };
  return [...tracks].sort(by[sort]);
}

export function sortAlbums<T extends AlbumLike>(albums: readonly T[], sort: AlbumSort): readonly T[] {
  const by: Record<AlbumSort, (a: T, b: T) => number> = {
    title: (a, b) => cmp(a.title, b.title),
    artist: (a, b) => cmp(a.artist, b.artist) || (a.year ?? 0) - (b.year ?? 0) || cmp(a.title, b.title),
    // Newest first; albums without a year go last.
    year: (a, b) => (b.year ?? -Infinity) - (a.year ?? -Infinity) || cmp(a.title, b.title),
  };
  return [...albums].sort(by[sort]);
}

/** "Most songs" orders by the unit the tiles show (`artistUnit`): albums first when the list counts albums. */
export function sortArtists<T extends ArtistLike>(artists: readonly T[], sort: ArtistSort, unit: 'songs' | 'albums' = 'songs'): readonly T[] {
  const bySongs =
    unit === 'albums'
      ? (a: T, b: T) => (b.albumCount ?? 0) - (a.albumCount ?? 0) || b.trackCount - a.trackCount || cmp(a.name, b.name)
      : (a: T, b: T) => b.trackCount - a.trackCount || (b.albumCount ?? 0) - (a.albumCount ?? 0) || cmp(a.name, b.name);
  return [...artists].sort(sort === 'songs' ? bySongs : (a, b) => cmp(a.name, b.name));
}
