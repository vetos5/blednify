// "Made for you" mixes from listening stats (core/mixes-plan.ts).
import { describe, expect, test } from 'bun:test';

import { planMixes } from '../src/core/mixes-plan';
import type { Partition } from '../src/core/stats-doc';

const info = (t: string) => ({ t, a: 'A', al: 'Al', ai: 'al1', ri: 'ar1', d: 200_000 });
function part(days: Record<string, Record<string, number>>): Partition {
  const p: Partition = { rev: 1, days: {}, tracks: {} };
  for (const [day, plays] of Object.entries(days)) {
    p.days[day] = { t: {}, h: {} };
    for (const [k, n] of Object.entries(plays)) {
      p.days[day].t[k] = [n, n * 100_000];
      p.tracks[k] = info(k);
    }
  }
  return p;
}
const keys = (xs: { key: string }[]) => xs.map((x) => x.key);

describe('planMixes', () => {
  const today = '2026-12-11';

  test('on repeat: played twice or more in the last 30 days, most played first, across devices', () => {
    const phone = part({ '2026-12-10': { a: 2, b: 1 }, '2026-12-01': { c: 5 }, '2026-11-01': { d: 9 } });
    const laptop = part({ '2026-12-09': { b: 2 } });
    expect(keys(planMixes([phone, laptop], today, new Set())['on-repeat'])).toEqual(['c', 'b', 'a']);
  });

  test('forgotten: favorites not played for 30 days; liked songs need one play and come first', () => {
    const p = part({ '2026-10-01': { old: 4, once: 1, likedOnce: 1 }, '2026-12-05': { fresh: 6 }, '2026-09-01': { old2: 3 } });
    expect(keys(planMixes([p], today, new Set(['likedOnce'])).forgotten)).toEqual(['likedOnce', 'old', 'old2']);
  });

  test('a favorite played again recently is not forgotten', () => {
    const p = part({ '2026-09-01': { a: 5 }, '2026-12-10': { a: 1 } });
    expect(planMixes([p], today, new Set()).forgotten).toEqual([]);
  });

  test('days after today (clock changes) are ignored', () => {
    const p = part({ '2027-01-01': { a: 3 } });
    expect(planMixes([p], today, new Set())['on-repeat']).toEqual([]);
  });
});
