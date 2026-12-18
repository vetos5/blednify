// The at-most-once-per-gap guard behind the Liked list's refresh (core/throttle.ts).
import { describe, expect, test } from 'bun:test';

import { throttled } from '../src/core/throttle';

describe('throttled', () => {
  test('runs the first call, skips calls inside the gap, runs again after it', () => {
    let t = 1_000;
    let runs = 0;
    const call = throttled(() => void runs++, 60_000, () => t);
    expect(call()).toBe(true);
    t += 59_999;
    expect(call()).toBe(false);
    expect(runs).toBe(1);
    t += 1;
    expect(call()).toBe(true);
    expect(runs).toBe(2);
  });

  test('a skipped call does not push the next run back', () => {
    let t = 0;
    let runs = 0;
    const call = throttled(() => void runs++, 100, () => t);
    call();
    t = 90;
    call();
    t = 100;
    expect(call()).toBe(true);
    expect(runs).toBe(2);
  });
});
