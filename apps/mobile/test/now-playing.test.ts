import { expect, test } from 'bun:test';

import { nowPlayingBody, nowPlayingStep, statusCode } from '../src/core/now-playing-pure';

const song = { key: 'r:1', title: 'Song', artist: 'Artist', album: 'Album', durationMs: 200_000 };

test('the server is told once per song, again after a seek or a repeat, and when it pauses', () => {
  const told = { key: 'r:1', startedAt: 100_000 };
  expect(nowPlayingStep(null, song, true, 0, 100_000)).toBe('put');
  expect(nowPlayingStep(told, song, true, 30_000, 130_000)).toBeNull();
  expect(nowPlayingStep(told, song, true, 28_000, 130_000)).toBeNull(); // rebuffered for 2 s
  expect(nowPlayingStep(told, song, true, 90_000, 130_000)).toBe('put');
  expect(nowPlayingStep(told, song, true, 0, 300_000)).toBe('put'); // repeat one
  expect(nowPlayingStep(told, { ...song, key: 'r:2' }, true, 30_000, 130_000)).toBe('put');
  expect(nowPlayingStep(told, song, false, 30_000, 130_000)).toBe('delete');
  expect(nowPlayingStep(told, null, false, 0, 130_000)).toBe('delete');
});

test('nothing is sent while nothing plays, or for a song without a name or length', () => {
  expect(nowPlayingStep(null, null, false, 0, 1)).toBeNull();
  expect(nowPlayingStep(null, song, false, 0, 1)).toBeNull();
  for (const bad of [{ title: ' ' }, { artist: '' }, { durationMs: 0 }]) expect(nowPlayingStep(null, { ...song, ...bad }, true, 0, 1)).toBeNull();
});

test('the body fits what the server takes', () => {
  expect(nowPlayingBody({ ...song, title: ` ${'x'.repeat(400)}`, durationMs: 1000.6 }, 5000.2)).toEqual({
    title: 'x'.repeat(300), artist: 'Artist', album: 'Album', durationMs: 1001, positionMs: 1001,
  });
  expect(nowPlayingBody(song, -3).positionMs).toBe(0);
  expect(statusCode('https://music.example.com/', 'abc')).toBe('https://music.example.com#abc');
});
