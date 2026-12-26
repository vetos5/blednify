import { expect, test } from 'bun:test';

import { clockOffset, driftCorrection, roomPosition, type Timeline } from '../src/core/rooms/rooms-pure';

test('the fastest clock sample wins under uneven network jitter', () => {
  const offset = 375;
  const samples = Array.from({ length: 20 }, (_, i) => {
    const sent = 1000 + i * 100;
    const outbound = i === 7 ? 12 : 80 + (i * 13) % 120;
    const inbound = i === 7 ? 10 : 45 + (i * 17) % 130;
    return { sent, received: sent + outbound + inbound, server: sent + outbound + offset };
  });
  expect(clockOffset(samples)).toBe(376);
  expect(clockOffset([])).toBe(0);
});

test('a scheduled start holds its place until its shared anchor', () => {
  const state: Timeline = { queue: [], index: 0, positionMs: 2000, at: 1000, playing: true, revision: 1 };
  expect(roomPosition(state, 900)).toBe(2000);
  expect(roomPosition(state, 1200, -30)).toBe(2170);
  expect(roomPosition({ ...state, playing: false }, 1500, 50)).toBe(2000);
});

test('drift correction has a deadband, a capped rate and a seek threshold', () => {
  expect(driftCorrection(-39, true)).toEqual({ rate: 1, seek: false });
  expect(driftCorrection(500, true)).toEqual({ rate: 1.025, seek: false });
  expect(driftCorrection(-1001, true)).toEqual({ rate: 1, seek: true });
  expect(driftCorrection(-1001, false)).toEqual({ rate: 0.975, seek: false });
});

test('steady correction converges despite jitter in the measured position', () => {
  let error = 420;
  for (let step = 0; step < 48; step++) {
    const jitter = ((step * 67) % 31) - 15;
    const { rate, seek } = driftCorrection(error + jitter, true);
    expect(seek).toBe(false);
    error -= 500 * (rate - 1);
  }
  expect(Math.abs(error)).toBeLessThan(50);
});
