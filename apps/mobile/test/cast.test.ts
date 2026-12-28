import { expect, test } from 'bun:test';

import { castHandoff, castMime, castPhase, castPosition, findCastable, shownCastState, skippedNotice, UncastableError } from '../src/core/player/cast-pure';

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

const queue = (castable: string) => {
  const asked: number[] = [];
  return {
    asked,
    prepare: async (at: number) => {
      asked.push(at);
      if (castable[at] === '!') throw new Error('offline');
      if (castable[at] !== 'y') throw new UncastableError(`no ${at}`);
      return at;
    },
    stale: () => false,
  };
};
const forward = (length: number) => (at: number) => (at + 1) % length;

test('a song chosen by hand is never swapped for another', async () => {
  const q = queue('ny');
  const result = await findCastable(0, { ...q, step: () => null });
  expect(result?.found).toBeNull();
  expect(result?.skipped).toEqual([0]);
  expect(result?.reason?.message).toBe('no 0');
  expect(q.asked).toEqual([0]);
});

test('a moving queue steps over the songs it cannot cast', async () => {
  const q = queue('nnyy');
  const result = await findCastable(0, { ...q, step: forward(4) });
  expect(result?.found).toEqual({ song: 2, media: 2 });
  expect(result?.skipped).toEqual([0, 1]);
});

test('nothing castable is gone through once and no more', async () => {
  const q = queue('nnn');
  const result = await findCastable(1, { ...q, step: forward(3) });
  expect(result?.found).toBeNull();
  expect(q.asked).toEqual([1, 2, 0]);
});

test('going back passes a skipped song and returns to where it left with nothing before it', async () => {
  const back = (left: number) => (at: number) => (at > 0 ? at - 1 : left);
  expect((await findCastable(1, { ...queue('yny'), step: back(2) }))?.found?.song).toBe(0);
  const q = queue('nny');
  expect((await findCastable(1, { ...q, step: back(2) }))?.found?.song).toBe(2);
  expect(q.asked).toEqual([1, 0, 2]);
});

test('a network or receiver failure is not a reason to skip', async () => {
  const q = queue('n!y');
  await expect(findCastable(0, { ...q, step: forward(3) })).rejects.toThrow('offline');
  expect(q.asked).toEqual([0, 1]);
});

test('a search nobody waits for stops', async () => {
  const q = queue('nny');
  expect(await findCastable(0, { ...q, step: forward(3), stale: () => true })).toBeNull();
  expect(q.asked).toEqual([0]);
});

test('the note names one skipped song and counts several', () => {
  expect(skippedNotice(['Blue'])).toBe('Skipped “Blue”: it can\'t be cast');
  expect(skippedNotice(['Blue', 'Red'])).toBe('Skipped 2 songs that can\'t be cast');
});

test('a receiver that is idle while it fetches the song has not ended it', () => {
  const idle = (extra = {}) => ({ playerState: 'IDLE', ...extra });
  expect(castPhase(idle(), false)).toBe('loading');
  expect(castPhase(idle({ extendedStatus: { playerState: 'LOADING' } }), true)).toBe('loading');
  expect(castPhase(idle({ idleReason: 'INTERRUPTED' }), false)).toBe('loading');
  expect(castPhase(idle({ idleReason: 'FINISHED' }), false)).toBe('loading');
  expect(castPhase(idle({ idleReason: 'FINISHED', loadingItemId: 3 }), true)).toBe('loading');
});

test('a song that began ends for the reason given', () => {
  const idle = (idleReason: string) => ({ playerState: 'IDLE', idleReason });
  expect(castPhase(idle('FINISHED'), true)).toBe('finished');
  expect(castPhase(idle('CANCELLED'), true)).toBe('ended');
  expect(castPhase(idle('INTERRUPTED'), true)).toBe('ended');
  expect(castPhase(idle('ERROR'), false)).toBe('error');
  expect(castPhase({ playerState: 'BUFFERING' }, false)).toBe('active');
});

test('a loading song that is not wanted to play is shown as paused, so Play is offered for it', () => {
  expect(shownCastState('LOADING', true)).toBe('LOADING');
  expect(shownCastState('LOADING', false)).toBe('PAUSED');
  expect(shownCastState('BUFFERING', false)).toBe('PAUSED');
  expect(shownCastState('PLAYING', false)).toBe('PLAYING');
  expect(shownCastState('IDLE', false)).toBe('IDLE');
});
