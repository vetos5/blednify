/**
 * Volume normalisation (ReplayGain): how loud to play a song so a quiet record and a loud master sound alike.
 * Pure: no player, no stores. The engine multiplies the result with the sleep-timer fade (engine.ts `outputGain`).
 *
 * Player volume can't amplify, so the gain is capped at 1.0: songs that are quieter than the reference stay as they
 * are and loud ones are brought down. The gain is also limited by the song's peak, so it can never push it into
 * clipping (a moot point under the cap, but a peak above 1.0 in the file's tags means the file itself clips).
 */

export type NormMode = 'off' | 'track' | 'album' | 'auto';

export const NORM_OPTIONS: readonly { value: NormMode; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'track', label: 'Song' },
  { value: 'album', label: 'Album' },
  { value: 'auto', label: 'Auto' },
];

export function parseNormMode(v: unknown, fallback: NormMode): NormMode {
  return v === 'off' || v === 'track' || v === 'album' || v === 'auto' ? v : fallback;
}

/** ReplayGain tags of a song as the server reports them: gain in dB, peak as a linear ratio (1.0 = full scale). */
export type Gains = {
  rgTrackGain?: number | null;
  rgTrackPeak?: number | null;
  rgAlbumGain?: number | null;
  rgAlbumPeak?: number | null;
};

const finite = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n);

/** dB → linear amplitude. */
export const dbToLinear = (db: number): number => 10 ** (db / 20);

/** What the song is played against: its own track, or its album. */
export type NormTarget = 'track' | 'album';

/**
 * Linear gain (0 < g ≤ 1) for a song. `target` picks the tags; when those are missing the other kind is used (a
 * track with only album tags still gets normalised), and a song with neither plays at 1.0.
 */
export function normGain(t: Gains, target: NormTarget): number {
  const pairs: [number | null | undefined, number | null | undefined][] =
    target === 'track'
      ? [
          [t.rgTrackGain, t.rgTrackPeak],
          [t.rgAlbumGain, t.rgAlbumPeak],
        ]
      : [
          [t.rgAlbumGain, t.rgAlbumPeak],
          [t.rgTrackGain, t.rgTrackPeak],
        ];
  const found = pairs.find(([gain]) => finite(gain));
  if (!found) return 1;
  const [gainDb, peak] = found;
  let g = dbToLinear(gainDb as number);
  if (finite(peak) && peak > 0) g = Math.min(g, 1 / peak);
  return Math.min(1, g);
}

/** The queue facts `albumInOrder` needs. */
export type QueueSong = { albumId: string; discNumber: number | null; trackNumber: number | null };

const order = (s: QueueSong) => (s.discNumber ?? 1) * 10_000 + (s.trackNumber ?? 0);

/**
 * Whether the song at `index` is part of an album playing in its own order: it and the songs around it share one
 * album (at least two in a row) and run by disc and track number. A shuffled queue, a mix of albums or a single song
 * from search is not.
 */
export function albumInOrder(songAt: (i: number) => QueueSong | undefined, length: number, index: number): boolean {
  const cur = songAt(index);
  if (!cur || !cur.albumId) return false;
  const same = (i: number) => songAt(i)?.albumId === cur.albumId;
  let from = index;
  while (from > 0 && same(from - 1)) from--;
  let to = index;
  while (to < length - 1 && same(to + 1)) to++;
  if (to === from) return false;
  for (let i = from + 1; i <= to; i++) if (order(songAt(i)!) <= order(songAt(i - 1)!)) return false;
  return true;
}

/**
 * The linear gain to play song `index` at. 1 when normalisation is off or the song carries no tags. `gainsOf` may
 * know more about a song than the queue's copy of it (tags fetched later).
 */
export function gainForQueue<S extends QueueSong & Gains>(
  mode: NormMode,
  songAt: (i: number) => S | undefined,
  length: number,
  index: number,
  gainsOf: (song: S) => Gains = (s) => s,
): number {
  const song = songAt(index);
  if (!song || mode === 'off') return 1;
  const target: NormTarget = mode === 'auto' ? (albumInOrder(songAt, length, index) ? 'album' : 'track') : mode;
  return normGain(gainsOf(song), target);
}
