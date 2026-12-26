import { describe, expect, test } from 'bun:test';

import {
  CONTROLS_HIDE_MS,
  DIM_AFTER_MS,
  driftAt,
  hasRail,
  playerCaptures,
  playerIdle,
  seekStep,
  seekTarget,
  tvInsets,
} from '../src/ui/tv/tv-pure';

describe('TV margins', () => {
  test('pages keep the overscan margin, the rail takes the left one', () => {
    expect(tvInsets('(tabs)')).toEqual({ top: 27, bottom: 27, left: 0, right: 48 });
    expect(tvInsets('album/[id]').left).toBe(0);
  });

  test('the player, lyrics and Wrapped have no rail and both side margins', () => {
    for (const route of ['player', 'lyrics', 'wrapped']) {
      expect(hasRail(route)).toBe(false);
      expect(tvInsets(route).left).toBe(48);
    }
    expect(hasRail('queue')).toBe(true);
  });
});

describe('seeking with the remote', () => {
  const song = 240_000;

  test('a press is 5 s, holding speeds up', () => {
    expect(seekStep(0, song)).toBe(5_000);
    expect(seekStep(6, song)).toBe(10_000);
    expect(seekStep(100, 3_600_000)).toBe(60_000);
  });

  test('a short song never jumps by more than a twentieth, nor less than 5 s', () => {
    expect(seekStep(100, song)).toBe(12_000);
    expect(seekStep(100, 30_000)).toBe(5_000);
  });

  test('stays inside the song', () => {
    expect(seekTarget(2_000, -1, 0, song)).toBe(0);
    expect(seekTarget(238_000, 1, 0, song)).toBe(239_000);
    expect(seekTarget(10_000, 1, 0, 0)).toBe(0);
  });
});

describe('the idle player', () => {
  test('hides its controls while playing, keeps them while paused, dims either way', () => {
    expect(playerIdle(0, true)).toBe('active');
    expect(playerIdle(CONTROLS_HIDE_MS, true)).toBe('hidden');
    expect(playerIdle(CONTROLS_HIDE_MS, false)).toBe('active');
    expect(playerIdle(DIM_AFTER_MS, false)).toBe('dimmed');
  });

  test('a hidden player takes the arrows to wake; the seek bar keeps left and right', () => {
    expect(playerCaptures('hidden', false)).toContain('down');
    expect(playerCaptures('active', true)).toEqual(['left', 'right', 'menu']);
    expect(playerCaptures('active', false)).toEqual(['menu']);
  });

  test('the drift goes round a small path', () => {
    for (let i = -3; i < 20; i++) {
      const { x, y } = driftAt(i);
      expect(Math.abs(x)).toBeLessThanOrEqual(8);
      expect(Math.abs(y)).toBeLessThanOrEqual(8);
    }
  });
});
