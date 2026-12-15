import { describe, expect, test } from 'bun:test';

import { albumInOrder, dbToLinear, gainForQueue, normGain, parseNormMode, type QueueSong } from '../src/core/normalize-pure';

describe('normGain', () => {
  test('is 10^(dB/20), so -6.02 dB halves the amplitude', () => {
    expect(dbToLinear(-20)).toBeCloseTo(0.1, 10);
    expect(normGain({ rgTrackGain: -6.0206 }, 'track')).toBeCloseTo(0.5, 3);
    expect(normGain({ rgTrackGain: -20 }, 'track')).toBeCloseTo(0.1, 6);
  });

  test('never amplifies: a positive gain plays at 1.0', () => {
    expect(normGain({ rgTrackGain: 4 }, 'track')).toBe(1);
    expect(normGain({ rgTrackGain: 0 }, 'track')).toBe(1);
  });

  test('is limited by the peak so the song cannot clip', () => {
    // -1 dB = 0.891, but the file already peaks at 2.0 (it clips): at most 1 / 2
    expect(normGain({ rgTrackGain: -1, rgTrackPeak: 2 }, 'track')).toBe(0.5);
    // a normal peak under 1 does not matter once the gain is capped
    expect(normGain({ rgTrackGain: -3, rgTrackPeak: 0.8 }, 'track')).toBeCloseTo(dbToLinear(-3), 6);
    expect(normGain({ rgTrackGain: -1, rgTrackPeak: 0 }, 'track')).toBeCloseTo(dbToLinear(-1), 6); // a 0 peak is not a peak
  });

  test('a song without tags plays at 1.0', () => {
    expect(normGain({}, 'track')).toBe(1);
    expect(normGain({ rgTrackGain: null, rgAlbumGain: null }, 'album')).toBe(1);
    expect(normGain({ rgTrackGain: Number.NaN }, 'track')).toBe(1);
  });

  test('the target picks the tags, the other kind fills in when they are missing', () => {
    const t = { rgTrackGain: -6.0206, rgAlbumGain: -12.0412, rgTrackPeak: 0.5, rgAlbumPeak: 0.4 };
    expect(normGain(t, 'track')).toBeCloseTo(0.5, 3);
    expect(normGain(t, 'album')).toBeCloseTo(0.25, 3);
    expect(normGain({ rgAlbumGain: -12.0412 }, 'track')).toBeCloseTo(0.25, 3);
    expect(normGain({ rgTrackGain: -6.0206 }, 'album')).toBeCloseTo(0.5, 3);
  });
});

const s = (albumId: string, track: number | null, disc: number | null = null): QueueSong => ({ albumId, trackNumber: track, discNumber: disc });
const at = (q: QueueSong[]) => (i: number) => q[i];

describe('albumInOrder', () => {
  test('an album played in track order is one; so is any position inside the run', () => {
    const q = [s('a', 1), s('a', 2), s('a', 3)];
    for (let i = 0; i < 3; i++) expect(albumInOrder(at(q), 3, i)).toBe(true);
  });

  test('discs count: disc 2 track 1 follows disc 1 track 9', () => {
    expect(albumInOrder(at([s('a', 9, 1), s('a', 1, 2)]), 2, 0)).toBe(true);
    expect(albumInOrder(at([s('a', 1, 2), s('a', 9, 1)]), 2, 0)).toBe(false);
  });

  test('a single song, a shuffled album and a mix of albums are not', () => {
    expect(albumInOrder(at([s('a', 1)]), 1, 0)).toBe(false);
    expect(albumInOrder(at([s('a', 3), s('a', 1), s('a', 2)]), 3, 1)).toBe(false);
    expect(albumInOrder(at([s('a', 1), s('b', 1), s('a', 2)]), 3, 0)).toBe(false);
    expect(albumInOrder(at([s('', 1), s('', 2)]), 2, 0)).toBe(false);
  });

  test('only the run around the song counts: an album followed by other music still is one', () => {
    const q = [s('a', 1), s('a', 2), s('z', 7)];
    expect(albumInOrder(at(q), 3, 1)).toBe(true);
    expect(albumInOrder(at(q), 3, 2)).toBe(false);
  });
});

describe('gainForQueue', () => {
  const song = (albumId: string, n: number): QueueSong & { rgTrackGain: number; rgAlbumGain: number } => ({
    ...s(albumId, n),
    rgTrackGain: -6.0206,
    rgAlbumGain: -12.0412,
  });
  const q = [song('a', 1), song('a', 2), song('b', 1)];
  const at = (i: number) => q[i];

  test('Off is 1; Song and Album pick their tags; Auto follows the queue', () => {
    expect(gainForQueue('off', at, 3, 0)).toBe(1);
    expect(gainForQueue('track', at, 3, 0)).toBeCloseTo(0.5, 3);
    expect(gainForQueue('album', at, 3, 2)).toBeCloseTo(0.25, 3);
    expect(gainForQueue('auto', at, 3, 0)).toBeCloseTo(0.25, 3); // album a plays in order
    expect(gainForQueue('auto', at, 3, 2)).toBeCloseTo(0.5, 3); // b is one song on its own
  });

  test('an empty queue or a bad index is 1', () => {
    expect(gainForQueue('auto', at, 3, -1)).toBe(1);
    expect(gainForQueue('auto', at, 3, 9)).toBe(1);
  });

  test('tags known only later can be supplied', () => {
    const bare = [{ ...s('a', 1) }];
    expect(gainForQueue('track', (i) => bare[i], 1, 0, () => ({ rgTrackGain: -6.0206 }))).toBeCloseTo(0.5, 3);
  });

  test('the saved mode is parsed defensively', () => {
    expect(parseNormMode('album', 'auto')).toBe('album');
    expect(parseNormMode('loud', 'auto')).toBe('auto');
    expect(parseNormMode(undefined, 'off')).toBe('off');
  });
});
