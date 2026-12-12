// Subsonic sync, pure parts (core/subsonic-queue.ts): the scrobble queue and its drain, and how a star round settles.
import { describe, expect, test } from 'bun:test';

import {
  drainScrobbles,
  MAX_QUEUE,
  parseScrobbleQueue,
  parseStarBase,
  serializeScrobbleQueue,
  settleStars,
  withoutScrobble,
  type DrainIo,
  type Scrobble,
} from '../src/core/subsonic-queue';

const S = 'https://nd.example|me';
const play = (i: number, s = S): Scrobble => ({ s, id: `song${i}`, t: 1000 + i });

describe('scrobble queue storage', () => {
  test('round trip; damaged or foreign storage is an empty queue', () => {
    const q = [play(1), play(2)];
    expect(parseScrobbleQueue(serializeScrobbleQueue(q))).toEqual(q);
    for (const bad of [null, undefined, '', '{', '{}', 'null', '"x"']) expect(parseScrobbleQueue(bad)).toEqual([]);
  });

  test('only the newest MAX_QUEUE plays are kept', () => {
    const q = Array.from({ length: MAX_QUEUE + 10 }, (_, i) => play(i));
    const back = parseScrobbleQueue(serializeScrobbleQueue(q));
    expect(back).toHaveLength(MAX_QUEUE);
    expect(back[0]).toEqual(play(10));
    expect(back.at(-1)).toEqual(play(MAX_QUEUE + 9));
  });

  test('withoutScrobble removes the sent play by identity or by its copy after a re-read, and nothing else', () => {
    const a = play(1);
    expect(withoutScrobble([a, play(2)], a)).toEqual([play(2)]);
    expect(withoutScrobble([play(1), play(2)], { ...a })).toEqual([play(2)]);
    // Same song played twice at different times, and the same time on another server: different plays.
    expect(withoutScrobble([a, { ...a, t: a.t + 1 }, { ...a, s: 'other|me' }], a)).toHaveLength(2);
  });
});

describe('star baseline storage', () => {
  const stored = JSON.stringify({ s: S, ids: ['a', 'b'], since: 42 });
  test('read back for the same server', () => {
    expect(parseStarBase(stored, S)).toEqual({ ids: new Set(['a', 'b']), since: 42 });
  });
  test('another server, or damaged storage, is no baseline (a first sync then removes nothing)', () => {
    expect(parseStarBase(stored, 'https://other|me')).toBeNull();
    expect(parseStarBase(stored, 'https://nd.example|you')).toBeNull();
    for (const bad of [null, undefined, '', '{', 'null', JSON.stringify({ s: S, ids: 'a', since: 1 })]) expect(parseStarBase(bad, S)).toBeNull();
  });
});

/** In-memory queue plus a scripted server: `answer` decides what each send does. */
function rig(initial: Scrobble[], answer: (s: Scrobble, n: number) => 'ok' | 'refused' | 'offline', during?: (n: number, io: { q: Scrobble[] }) => void) {
  const state = { q: [...initial], sent: [] as Scrobble[], writes: 0 };
  const io: DrainIo = {
    read: () => [...state.q],
    write: (q) => {
      state.q = q;
      state.writes++;
    },
    send: async (s) => {
      state.sent.push(s);
      during?.(state.sent.length, state);
      const r = answer(s, state.sent.length);
      if (r !== 'ok') throw new Error(r);
    },
    refused: (e) => (e as Error).message === 'refused',
  };
  return { state, io };
}

describe('drainScrobbles', () => {
  test('sends the plays of this server oldest first and empties its part of the queue', async () => {
    const other = play(9, 'https://other|me');
    const { state, io } = rig([play(1), other, play(2), play(3)], () => 'ok');
    expect(await drainScrobbles(S, io)).toBe(3);
    expect(state.sent.map((s) => s.id)).toEqual(['song1', 'song2', 'song3']);
    // Another server's plays wait for their own server.
    expect(state.q).toEqual([other]);
  });

  test('offline: stops at the first play, and every play stays queued', async () => {
    const { state, io } = rig([play(1), play(2)], () => 'offline');
    expect(await drainScrobbles(S, io)).toBe(0);
    expect(state.sent).toHaveLength(1);
    expect(state.q).toEqual([play(1), play(2)]);
    expect(state.writes).toBe(0);
  });

  test('connection comes back mid-way: what went out is gone, the rest stays for next time', async () => {
    const { state, io } = rig([play(1), play(2), play(3)], (_s, n) => (n <= 1 ? 'ok' : 'offline'));
    expect(await drainScrobbles(S, io)).toBe(1);
    expect(state.q).toEqual([play(2), play(3)]);
  });

  test('a play the server refuses is dropped so it cannot block the ones behind it', async () => {
    const { state, io } = rig([play(1), play(2)], (s) => (s.id === 'song1' ? 'refused' : 'ok'));
    expect(await drainScrobbles(S, io)).toBe(2);
    expect(state.sent.map((s) => s.id)).toEqual(['song1', 'song2']);
    expect(state.q).toEqual([]);
  });

  test('a play queued while the drain is running is kept and sent too', async () => {
    const { state, io } = rig([play(1)], () => 'ok', (n, st) => {
      if (n === 1) st.q.push(play(2));
    });
    expect(await drainScrobbles(S, io)).toBe(2);
    expect(state.q).toEqual([]);
  });

  test('an empty queue sends nothing', async () => {
    const { state, io } = rig([], () => 'ok');
    expect(await drainScrobbles(S, io)).toBe(0);
    expect(state.sent).toEqual([]);
  });
});

describe('settleStars', () => {
  const ids = (s: Set<string>) => [...s].sort();

  test('a star that took (read back) is agreed', () => {
    const r = settleStars(['a'], ['c'], new Set(['a', 'c']), [], true);
    expect(ids(r.agreed)).toEqual(['a', 'c']);
    expect(r.gone).toEqual([]);
  });

  test('a star that did not take on a first sync stays a local-only like: not agreed, not unliked', () => {
    const r = settleStars(['a'], ['c'], new Set(['a']), [], false);
    expect(ids(r.agreed)).toEqual(['a']);
    expect(r.gone).toEqual([]);
  });

  test('a star that did not take on a later sync means the song is gone from the server: unlike it here', () => {
    const r = settleStars(['a'], ['c', 'd'], new Set(['a', 'd']), [], true);
    expect(ids(r.agreed)).toEqual(['a', 'd']);
    expect(r.gone).toEqual(['c']);
  });

  test('unstarred songs are no longer agreed', () => {
    const r = settleStars(['a', 'b'], [], new Set(), ['b'], true);
    expect(ids(r.agreed)).toEqual(['a']);
  });

  test('nothing to do: what the server has is what is agreed', () => {
    const r = settleStars(new Set(['a', 'b']).values(), [], new Set(), [], false);
    expect(ids(r.agreed)).toEqual(['a', 'b']);
    expect(r.gone).toEqual([]);
  });
});
