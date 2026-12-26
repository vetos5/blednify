import { t, tn } from '@/i18n';

/** "47 min", "1 hr 12 min" — for collection totals (track times use core's formatDuration). */
export function humanDuration(ms: number): string {
  const totalMin = Math.round(ms / 60000);
  if (totalMin < 60) return t('{n} min', { n: Math.max(1, totalMin) });
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m ? t('{h} hr {m} min', { h, m }) : t('{h} hr', { h });
}

export function plural(n: number, one: string, many = `${one}s`, context?: string): string {
  return tn(`{count} ${one}`, `{count} ${many}`, n, undefined, context);
}

/** What the artist tiles of one list count: songs, or albums when the server only counts those (Codetta, some Subsonic servers). */
export type ArtistUnit = 'songs' | 'albums';

/**
 * One unit for the whole list, so its tiles are comparable: albums as soon as the server's artists come with albums but no
 * song counts. Artists made from songs on the phone (downloads, imports) know both counts, but would otherwise say "1 song"
 * between tiles saying "3 albums".
 */
export const artistUnit = (artists: readonly { origin: string; trackCount: number; albumCount: number }[]): ArtistUnit =>
  artists.some((a) => a.origin === 'remote' && a.trackCount === 0 && a.albumCount > 0) ? 'albums' : 'songs';

/**
 * What an artist tile says about how much there is, in the list's `unit`: songs (nothing when the server doesn't count
 * them and there are no albums either), or albums, or nothing when that count isn't known. Never "0 songs".
 */
export function artistCountLabel(a: { trackCount: number; albumCount: number }, unit: ArtistUnit = 'songs'): string {
  if (unit === 'albums') return a.albumCount > 0 ? plural(a.albumCount, 'album') : '';
  if (a.trackCount > 0) return plural(a.trackCount, 'song');
  if (a.albumCount > 0) return plural(a.albumCount, 'album');
  return '';
}
