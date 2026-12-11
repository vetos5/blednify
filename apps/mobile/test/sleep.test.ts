import { describe, expect, test } from 'bun:test';

import {
  armSleep,
  chainsNext,
  extendSleep,
  fadeGain,
  formatSleepLeft,
  SLEEP_FADE_MS,
  sleepRemainingMs,
  sleepStep,
  songEndAction,
  type SleepTimer,
} from '../src/core/player/sleep';

const T0 = 1_700_000_000_000;
const MIN = 60_000;

describe('armSleep / extendSleep / sleepRemainingMs', () => {
  test('a preset sets the deadline that many minutes from now', () => {
    const t = armSleep(15, T0);
    expect(t).toEqual({ kind: 'time', deadline: T0 + 15 * MIN });
    expect(sleepRemainingMs(t, T0 + 5 * MIN)).toBe(10 * MIN);
  });
  test('time left never goes negative', () => {
    expect(sleepRemainingMs(armSleep(5, T0), T0 + 6 * MIN)).toBe(0);
  });
  test('"end of song" has no time left to show', () => {
    expect(sleepRemainingMs({ kind: 'endOfSong' }, T0)).toBeNull();
  });
  test('extending adds to the deadline', () => {
    const t = extendSleep(armSleep(5, T0), 15, T0 + MIN);
    expect(sleepRemainingMs(t, T0 + MIN)).toBe(19 * MIN);
  });
  test('extending an overdue timer counts from now', () => {
    const t = extendSleep(armSleep(5, T0), 5, T0 + 5 * MIN + 3_000);
    expect(sleepRemainingMs(t, T0 + 5 * MIN + 3_000)).toBe(5 * MIN);
  });
  test('"end of song" is not extended', () => {
    const t: SleepTimer = { kind: 'endOfSong' };
    expect(extendSleep(t, 5, T0)).toBe(t);
  });
});

describe('fadeGain', () => {
  test('full volume until the fade starts', () => {
    expect(fadeGain(SLEEP_FADE_MS)).toBe(1);
    expect(fadeGain(10 * MIN)).toBe(1);
  });
  test('falls to silence at the deadline, monotonically', () => {
    expect(fadeGain(0)).toBe(0);
    expect(fadeGain(-1_000)).toBe(0);
    let last = 1;
    for (let ms = SLEEP_FADE_MS - 500; ms > 0; ms -= 500) {
      const g = fadeGain(ms);
      expect(g).toBeLessThan(last);
      expect(g).toBeGreaterThan(0);
      last = g;
    }
  });
  test('half way through the fade is quieter than half (squared curve)', () => {
    expect(fadeGain(SLEEP_FADE_MS / 2)).toBeCloseTo(0.25);
  });
});

describe('sleepStep (one clock tick: a status event or the foreground timeout)', () => {
  const t = armSleep(30, T0);
  const deadline = T0 + 30 * MIN;

  test('before the fade: keep playing at full volume', () => {
    expect(sleepStep(t, T0 + MIN, true, true)).toEqual({ kind: 'run', gain: 1 });
  });
  test('during the fade the gain drops while playing', () => {
    const s = sleepStep(t, deadline - SLEEP_FADE_MS / 2, true, true);
    expect(s.kind).toBe('run');
    expect(s.kind === 'run' && s.gain).toBeCloseTo(0.25);
  });
  test('paused by hand during the fade: volume back to full (nothing heard, nothing left quiet)', () => {
    expect(sleepStep(t, deadline - 2_000, false, true)).toEqual({ kind: 'run', gain: 1 });
  });
  test('the deadline passes while playing: fire', () => {
    expect(sleepStep(t, deadline, true, true)).toEqual({ kind: 'fire' });
  });
  test('late status events (throttled background) still fire, however late', () => {
    expect(sleepStep(t, deadline + 45_000, true, true)).toEqual({ kind: 'fire' });
  });
  test('the deadline passed while paused: lapse, never cut off the next play', () => {
    expect(sleepStep(t, deadline + 1, false, false)).toEqual({ kind: 'lapse' });
    // First tick after the user resumed an hour later.
    expect(sleepStep(t, deadline + 60 * MIN, true, false)).toEqual({ kind: 'lapse' });
  });
  test('paused by hand, resumed before the deadline: the timer still runs', () => {
    expect(sleepStep(t, deadline - 5 * MIN, true, false)).toEqual({ kind: 'run', gain: 1 });
  });
  test('"end of song" ignores the clock', () => {
    expect(sleepStep({ kind: 'endOfSong' }, T0 + 999 * MIN, true, true)).toEqual({ kind: 'run', gain: 1 });
  });
});

describe('"end of song"', () => {
  test('no timer, or a timed one: a song ending advances as usual', () => {
    expect(songEndAction(null, 4)).toEqual({ kind: 'advance' });
    expect(songEndAction(armSleep(5, T0), 4)).toEqual({ kind: 'advance' });
  });
  test('armed: stop on the next song, so Play resumes there', () => {
    expect(songEndAction({ kind: 'endOfSong' }, 4)).toEqual({ kind: 'stop', at: 4 });
  });
  test('armed on the last song: stop with nowhere to go', () => {
    expect(songEndAction({ kind: 'endOfSong' }, null)).toEqual({ kind: 'stop', at: null });
  });
  test('native chains the next song unless "end of song" is armed', () => {
    expect(chainsNext(null)).toBe(true);
    expect(chainsNext(armSleep(5, T0))).toBe(true);
    expect(chainsNext({ kind: 'endOfSong' })).toBe(false);
  });
});

describe('formatSleepLeft', () => {
  test('minutes and seconds, rounded up', () => {
    expect(formatSleepLeft(15 * MIN)).toBe('15:00');
    expect(formatSleepLeft(61_001)).toBe('1:02');
    expect(formatSleepLeft(400)).toBe('0:01');
    expect(formatSleepLeft(0)).toBe('0:00');
    expect(formatSleepLeft(-5)).toBe('0:00');
  });
  test('hours once past 60 minutes (extended)', () => {
    expect(formatSleepLeft(75 * MIN)).toBe('1:15:00');
  });
});
