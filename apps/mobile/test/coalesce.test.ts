// coalesce (core/coalesce.ts): the "run now, or once more after the one running" guard used by the Subsonic star sync
// and the liked-songs downloader.
import { describe, expect, test } from 'bun:test';

import { coalesce } from '../src/core/coalesce';

/** A job whose runs finish only when the test says so. */
function gated() {
  const runs: (() => void)[] = [];
  let started = 0;
  const job = () =>
    new Promise<void>((resolve) => {
      started++;
      runs.push(resolve);
    });
  return { job, runs, started: () => started };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('coalesce', () => {
  test('runs the job once per call when calls do not overlap', async () => {
    let n = 0;
    const run = coalesce(async () => void n++);
    await run();
    await run();
    expect(n).toBe(2);
  });

  test('calls during a run share it and cause exactly one more run, however many there were', async () => {
    const g = gated();
    const run = coalesce(g.job);
    const first = run();
    const a = run();
    const b = run();
    const c = run();
    expect(a).toBe(first);
    expect(b).toBe(first);
    expect(c).toBe(first);
    await tick();
    expect(g.started()).toBe(1);
    g.runs[0]!();
    await tick();
    expect(g.started()).toBe(2);
    g.runs[1]!();
    await first;
    expect(g.started()).toBe(2);
  });

  test('a call after the run has finished starts a new run', async () => {
    const g = gated();
    const run = coalesce(g.job);
    const p = run();
    await tick();
    g.runs[0]!();
    await p;
    const q = run();
    await tick();
    expect(g.started()).toBe(2);
    g.runs[1]!();
    await q;
  });

  test('a failing job rejects the run (no more runs) and the next call starts fresh', async () => {
    let n = 0;
    const run = coalesce(async () => {
      n++;
      if (n === 1) throw new Error('offline');
    });
    await expect(run()).rejects.toThrow('offline');
    await run();
    expect(n).toBe(2);
  });

  test('independent wrappers do not share state', async () => {
    const g1 = gated();
    const g2 = gated();
    const r1 = coalesce(g1.job);
    const r2 = coalesce(g2.job);
    const p1 = r1();
    const p2 = r2();
    await tick();
    expect(g1.started()).toBe(1);
    expect(g2.started()).toBe(1);
    g1.runs[0]!();
    g2.runs[0]!();
    await Promise.all([p1, p2]);
  });
});
