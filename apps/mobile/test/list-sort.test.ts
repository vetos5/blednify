// Library list sorting and filtering (ui/list-sort.ts).
import { describe, expect, test } from 'bun:test';

import { artistCountLabel, artistUnit } from '../src/ui/format';
import { filterAlbums, filterTracks, sortAlbums, sortArtists, sortTracks } from '../src/ui/list-sort';

const t = (title: string, artist: string, album: string, addedAt = '', trackNumber: number | null = null, discNumber: number | null = null) => ({
  title,
  artist,
  album,
  addedAt,
  trackNumber,
  discNumber,
});

describe('tracks', () => {
  const list = [
    t('Zebra', 'Beyoncé', 'B', '2026-01-02', 2),
    t('apple', 'abba', 'A', '2026-03-01', 1),
    t('Track 10', 'Abba', 'A', '', 10),
    t('Track 2', 'abba', 'A', '2025-12-31', 2),
  ];
  const titles = (xs: readonly { title: string }[]) => xs.map((x) => x.title);

  test('default keeps the order', () => expect(sortTracks(list, 'default')).toBe(list));
  test('title: case-insensitive, numbers in order', () => expect(titles(sortTracks(list, 'title'))).toEqual(['apple', 'Track 2', 'Track 10', 'Zebra']));
  test('artist then album then track number', () => expect(titles(sortTracks(list, 'artist'))).toEqual(['apple', 'Track 2', 'Track 10', 'Zebra']));
  test('recently added first, undated last', () => expect(titles(sortTracks(list, 'added'))).toEqual(['apple', 'Zebra', 'Track 2', 'Track 10']));
  test('filter: every word, accents and case ignored', () => {
    expect(titles(filterTracks(list, 'beyonce'))).toEqual(['Zebra']);
    expect(titles(filterTracks(list, 'abba track'))).toEqual(['Track 10', 'Track 2']);
    expect(filterTracks(list, '  ')).toBe(list);
  });
});

describe('albums and artists', () => {
  const albums = [
    { title: 'b', artist: 'Y', year: 2001 },
    { title: 'a', artist: 'Z', year: null },
    { title: 'c', artist: 'Y', year: 1999 },
  ];
  test('year: newest first, no year last', () => expect(sortAlbums(albums, 'year').map((a) => a.title)).toEqual(['b', 'c', 'a']));
  test('artist then year', () => expect(sortAlbums(albums, 'artist').map((a) => a.title)).toEqual(['c', 'b', 'a']));
  test('filter by artist', () => expect(filterAlbums(albums, 'y').map((a) => a.title)).toEqual(['b', 'c']));
  test('artists by songs', () =>
    expect(sortArtists([{ name: 'a', trackCount: 1 }, { name: 'b', trackCount: 5 }], 'songs').map((a) => a.name)).toEqual(['b', 'a']));
  test('artists by songs: a server that only counts albums falls back to them, then to the name', () =>
    expect(
      sortArtists(
        [
          { name: 'c', trackCount: 0, albumCount: 1 },
          { name: 'b', trackCount: 0, albumCount: 3 },
          { name: 'a', trackCount: 0, albumCount: 3 },
        ],
        'songs',
      ).map((a) => a.name),
    ).toEqual(['a', 'b', 'c']));
});

describe('artist tile count', () => {
  test('songs when the server counts them', () => expect(artistCountLabel({ trackCount: 12, albumCount: 2 })).toBe('12 songs'));
  test('one song is singular', () => expect(artistCountLabel({ trackCount: 1, albumCount: 1 })).toBe('1 song'));
  test('albums when only those are known (Codetta): never "0 songs"', () => {
    expect(artistCountLabel({ trackCount: 0, albumCount: 3 })).toBe('3 albums');
    expect(artistCountLabel({ trackCount: 0, albumCount: 1 })).toBe('1 album');
  });
  test('nothing when neither is known', () => expect(artistCountLabel({ trackCount: 0, albumCount: 0 })).toBe(''));

  test('a server that only counts albums sets the unit for the whole list: the phone\'s artists say albums too (RGTest: "1 album", not "1 song")', () => {
    const codetta = [{ origin: 'remote', trackCount: 0, albumCount: 3 }];
    const unit = artistUnit([...codetta, { origin: 'remote', trackCount: 0, albumCount: 0 }]);
    expect(unit).toBe('albums');
    expect(artistCountLabel({ trackCount: 1, albumCount: 1 }, unit)).toBe('1 album'); // a downloaded song's artist
    expect(artistCountLabel({ trackCount: 0, albumCount: 3 }, unit)).toBe('3 albums');
    expect(artistCountLabel({ trackCount: 0, albumCount: 0 }, unit)).toBe('');
    expect(artistCountLabel({ trackCount: 5, albumCount: 0 }, unit)).toBe(''); // unknown albums: nothing, not a mix of units
  });

  test('a server that counts songs keeps songs; phone-only lists and empty lists too', () => {
    expect(artistUnit([{ origin: 'remote', trackCount: 12, albumCount: 2 }])).toBe('songs');
    expect(artistUnit([{ origin: 'local', trackCount: 0, albumCount: 2 }])).toBe('songs');
    expect(artistUnit([])).toBe('songs');
  });

  test('"Most songs" follows the unit', () => {
    const list = [
      { name: 'phone', trackCount: 1, albumCount: 1 },
      { name: 'big', trackCount: 0, albumCount: 3 },
    ];
    expect(sortArtists(list, 'songs').map((a) => a.name)).toEqual(['phone', 'big']);
    expect(sortArtists(list, 'songs', 'albums').map((a) => a.name)).toEqual(['big', 'phone']);
  });
});
