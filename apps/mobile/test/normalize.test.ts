import { describe, expect, test } from 'bun:test';

import { albumInOrder, dbToLinear, gainForQueue, ignoresMediaVolume, LOUDNESS_DB, normGain, parseLoudness, parseNormMode, type QueueSong } from '../src/core/normalize-pure';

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

describe('where the web app can\'t change the volume', () => {
  test('Safari on iPhone and iPad (also as "Macintosh" with a touch screen); not a desktop browser or Android', () => {
    expect(ignoresMediaVolume('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1')).toBe(true);
    expect(ignoresMediaVolume('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)')).toBe(true);
    expect(ignoresMediaVolume('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15', 5)).toBe(true);
    expect(ignoresMediaVolume('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15', 0)).toBe(false);
    expect(ignoresMediaVolume('Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36', 5)).toBe(false);
    expect(ignoresMediaVolume('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130 Safari/537.36')).toBe(false);
  });
});

describe('loudness pre-amp', () => {
  test('adds its dB to the tag before the cap: loud masters are cut less', () => {
    expect(normGain({ rgTrackGain: -8 }, 'track', 2)).toBeCloseTo(dbToLinear(-6), 6);
    expect(normGain({ rgTrackGain: -8 }, 'track', 4)).toBeCloseTo(dbToLinear(-4), 6);
    expect(normGain({ rgTrackGain: -8 }, 'track', 0)).toBeCloseTo(dbToLinear(-8), 6);
  });

  test('is still capped at 1.0, so a quiet song and a song at 0 dB stay put', () => {
    expect(normGain({ rgTrackGain: 0 }, 'track', 4)).toBe(1);
    expect(normGain({ rgTrackGain: -1 }, 'track', 4)).toBe(1);
    expect(normGain({ rgTrackGain: 3 }, 'track', 4)).toBe(1);
  });

  test('never clips: the peak limit applies after the pre-amp', () => {
    // -3 dB + 4 dB would be capped at 1, but the file peaks at 2.0: at most 0.5
    expect(normGain({ rgTrackGain: -3, rgTrackPeak: 2 }, 'track', 4)).toBe(0.5);
    // -6 dB + 4 dB = -2 dB = 0.794; peak 1.5 allows 0.667
    expect(normGain({ rgTrackGain: -6, rgTrackPeak: 1.5 }, 'track', 4)).toBeCloseTo(1 / 1.5, 6);
    for (const db of [-12, -6, -3, 0, 2]) for (const peak of [0.3, 0.9, 1, 1.4, 3]) for (const pre of [0, 2, 4]) {
      expect(normGain({ rgTrackGain: db, rgTrackPeak: peak }, 'track', pre) * Math.max(peak, 1e-9)).toBeLessThanOrEqual(1 + 1e-9);
    }
  });

  test('a song without tags stays at 1.0 and a missing pre-amp is 0 dB', () => {
    expect(normGain({}, 'track', 4)).toBe(1);
    expect(normGain({ rgTrackGain: -6.0206 }, 'track')).toBeCloseTo(0.5, 3);
    expect(normGain({ rgTrackGain: -6.0206 }, 'track', Number.NaN)).toBeCloseTo(0.5, 3);
  });

  test('gainForQueue passes it on; the settings are Quiet 0, Standard +2, Loud +4', () => {
    const song = { albumId: 'a', trackNumber: 1, discNumber: null, rgTrackGain: -8 };
    expect(gainForQueue('track', () => song, 1, 0, (x) => x, LOUDNESS_DB.loud)).toBeCloseTo(dbToLinear(-4), 6);
    expect(LOUDNESS_DB).toEqual({ quiet: 0, standard: 2, loud: 4 });
    expect(parseLoudness('loud', 'standard')).toBe('loud');
    expect(parseLoudness('nope', 'standard')).toBe('standard');
    expect(parseLoudness(null, 'standard')).toBe('standard');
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
