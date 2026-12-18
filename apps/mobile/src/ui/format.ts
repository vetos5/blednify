/** "47 min", "1 hr 12 min" — for collection totals (track times use core's formatDuration). */
export function humanDuration(ms: number): string {
  const totalMin = Math.round(ms / 60000);
  if (totalMin < 60) return `${Math.max(1, totalMin)} min`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString()} ${n === 1 ? one : many}`;
}

/**
 * What an artist tile says about how much there is: its songs, or its albums when the server doesn't count songs
 * (Codetta lists albums only), or nothing when neither is known. Never "0 songs" for an artist that has albums.
 */
export function artistCountLabel(a: { trackCount: number; albumCount: number }): string {
  if (a.trackCount > 0) return plural(a.trackCount, 'song');
  if (a.albumCount > 0) return plural(a.albumCount, 'album');
  return '';
}
