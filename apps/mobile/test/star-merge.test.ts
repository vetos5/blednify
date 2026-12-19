// Likes ⇄ Subsonic stars: the three-way merge (core/star-merge.ts).
import { describe, expect, test } from 'bun:test';

import { mergeStars } from '../src/core/star-merge';

const set = (...ids: string[]) => new Set(ids);
const none = new Set<string>();
const likes = (entries: Record<string, number>) => new Map(Object.entries(entries));

describe('mergeStars', () => {
  test('first sync: server stars are liked here, local likes are offered to the server, nothing removed', () => {
    expect(mergeStars(set('a', 'b'), likes({ b: 1, c: 1 }), null, none)).toEqual({ star: ['c'], unstar: [], like: ['a'], unlike: [] });
  });

  test('a like made here after the last sync is starred; one from before it (another server) is left alone', () => {
    const base = { ids: set('a'), since: 100 };
    expect(mergeStars(set('a'), likes({ a: 50, new: 200, old: 10 }), base, none)).toEqual({ star: ['new'], unstar: [], like: [], unlike: [] });
  });

  test('unliked here: unstar; unstarred on the server: unlike here', () => {
    const base = { ids: set('a', 'b'), since: 0 };
    expect(mergeStars(set('a'), likes({ b: 5 }), base, set('a'))).toEqual({ star: [], unstar: ['a'], like: [], unlike: ['b'] });
  });

  test('a like that is merely missing here is not an unlike: the server keeps its star and the like comes back', () => {
    const base = { ids: set('a', 'b'), since: 0 };
    expect(mergeStars(set('a', 'b'), likes({}), base, none)).toEqual({ star: [], unstar: [], like: ['a', 'b'], unlike: [] });
    // Only the song with a recorded unlike loses its star.
    expect(mergeStars(set('a', 'b'), likes({}), base, set('b'))).toEqual({ star: [], unstar: ['b'], like: ['a'], unlike: [] });
  });

  test('first sync (no baseline): the server wins even for a song with an unlike on record, and nothing is removed', () => {
    expect(mergeStars(set('a', 'b'), likes({}), null, set('a', 'b'))).toEqual({ star: [], unstar: [], like: ['a', 'b'], unlike: [] });
  });

  test('starred on the server since the last sync: liked here', () => {
    expect(mergeStars(set('a', 'n'), likes({ a: 1 }), { ids: set('a'), since: 0 }, none)).toEqual({ star: [], unstar: [], like: ['n'], unlike: [] });
  });

  test('in step: nothing to do', () => {
    expect(mergeStars(set('a'), likes({ a: 1 }), { ids: set(), since: 0 }, none)).toEqual({ star: [], unstar: [], like: [], unlike: [] });
  });
});
