import { expect, test } from 'bun:test';

import { castHandoff, castMime, castPosition } from '../src/core/player/cast-pure';

test('the Cast clock advances only while playing and caps at track duration', () => {
  const clock = { position: 2_000, duration: 5_000, state: 'PLAYING', at: 10_000 };
  expect(castPosition(clock, 11_500)).toBe(3_500);
  expect(castPosition(clock, 20_000)).toBe(5_000);
  expect(castPosition({ ...clock, state: 'BUFFERING' }, 20_000)).toBe(2_000);
});

test('return to phone preserves intent and connection loss always pauses', () => {
  const clock = { position: 2_000, duration: 5_000, state: 'PLAYING', at: 10_000 };
  expect(castHandoff(clock, 11_000, 'phone')).toEqual({ position: 3_000, playing: true });
  expect(castHandoff(clock, 11_000, 'lost')).toEqual({ position: 2_000, playing: false });
  expect(castHandoff({ ...clock, state: 'PAUSED' }, 11_000, 'phone')).toEqual({ position: 2_000, playing: false });
});

test('Cast MIME rejects lossless MP4 despite sharing the AAC container', () => {
  expect(castMime('audio/mp4', 'ALAC')).toBeNull();
  expect(castMime('audio/mp4', 'AAC LC')).toBe('audio/mp4');
  expect(castMime('audio/mp4', 'MPEG-4/AAC')).toBe('audio/mp4');
  expect(castMime('audio/x-m4a', 'aac')).toBe('audio/mp4');
  expect(castMime('audio/mp4', 'MPEG-4/ALAC')).toBeNull();
  expect(castMime('audio/flac', 'FLAC', 6)).toBeNull();
});
