// When the Liquid Glass tab bar folds into its active tab (ui/chrome-minimize.ts).
import { describe, expect, test } from 'bun:test';

import { AT_TOP, FOLD_AFTER, FOLD_MIN_TOP, initialScroll, scrollIntent, UNFOLD_AFTER } from '../src/ui/chrome-minimize';

const MAX = 5000;
/** Feeds a list of scroll offsets through the rule. */
function run(tops: number[], from = initialScroll(0), max = MAX) {
  return tops.reduce((s, top) => scrollIntent(s, top, max), from);
}

describe('scrollIntent', () => {
  test('scrolling down far enough folds the bar', () => {
    expect(run([100, 140]).minimized).toBe(true);
  });
  test('a small scroll down does not', () => {
    expect(run([10, 20]).minimized).toBe(false);
    expect(run([110, 100 + FOLD_AFTER - 1], initialScroll(100)).minimized).toBe(false);
    expect(run([110, 100 + FOLD_AFTER], initialScroll(100)).minimized).toBe(true);
  });
  test('near the top of the page the bar stays out, however far one jump goes', () => {
    expect(run([FOLD_MIN_TOP - 1]).minimized).toBe(false);
    expect(run([30, 60, FOLD_MIN_TOP - 1]).minimized).toBe(false);
  });
  test('scrolling up a little brings it back, and so does reaching the top', () => {
    const folded = run([100, 200, 300]);
    expect(folded.minimized).toBe(true);
    expect(scrollIntent(folded, 300 - UNFOLD_AFTER + 1, MAX).minimized).toBe(true);
    expect(scrollIntent(folded, 300 - UNFOLD_AFTER, MAX).minimized).toBe(false);
    expect(scrollIntent(folded, AT_TOP, MAX).minimized).toBe(false);
    expect(scrollIntent(folded, 0, MAX).minimized).toBe(false);
  });
  test('each change of direction restarts the distance travelled', () => {
    // down 20, up 5 (not enough to unfold), down 20 again: 20 < 32 since the turn
    const from = initialScroll(100);
    expect(run([120, 115, 135], from).minimized).toBe(false);
    expect(run([120, 115, 135, 150], from).minimized).toBe(true);
  });
  test('an unchanged offset (a horizontal scroll) changes nothing', () => {
    const s = run([100, 200]);
    expect(scrollIntent(s, 200, MAX)).toBe(s);
  });
  test('rubber-banding past the end is not a scroll up', () => {
    const folded = run([4900, 5000]);
    expect(folded.minimized).toBe(true);
    // Safari overshoots to 5040, then settles back to 5000: still folded
    const settled = run([5040, 5000], folded);
    expect(settled.minimized).toBe(true);
    // and the bounce at the top of the page (negative offsets) leaves it unfolded
    expect(run([-30, 0], initialScroll(10)).minimized).toBe(false);
  });
});
