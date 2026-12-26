import { describe, expect, test } from 'bun:test';
import { browseGenres, browseYears } from '../src/core/library-browse-pure';
import type { AppTrack } from '../src/core/types';

const track = (genre: string | null, year: number | null) => ({ genre, year }) as AppTrack;

describe('library browsing', () => {
  test('splits and merges genre tags without duplicating a song', () => {
    const a = track('Rock; Pop; rock', 1999);
    const b = track('POP', 2001);
    expect(browseGenres([a, b]).map((g) => [g.name, g.tracks.length])).toEqual([['Pop', 2], ['Rock', 1]]);
  });
  test('groups valid years by decade, newest first', () => {
    expect(browseYears([track(null, 1999), track(null, 2001), track(null, null), track(null, 1991)]).map((g) => [g.decade, g.years.map((y) => y.year)])).toEqual([[2000, [2001]], [1990, [1999, 1991]]]);
  });
});
