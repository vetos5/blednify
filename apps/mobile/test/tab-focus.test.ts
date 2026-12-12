// Tab press / position rules shared by the classic and floating bars (ui/tab-focus.ts).
import { describe, expect, test } from 'bun:test';

import { nearestTab, shouldJumpToTab } from '../src/ui/tab-focus';

describe('shouldJumpToTab', () => {
  test('pressing a tab other than the focused one navigates', () => {
    expect(shouldJumpToTab(2, 0)).toBe(true);
    expect(shouldJumpToTab(0, 2)).toBe(true);
    expect(shouldJumpToTab(1, 2)).toBe(true);
  });
  test('pressing the focused tab does not', () => {
    expect(shouldJumpToTab(0, 0)).toBe(false);
    expect(shouldJumpToTab(2, 2)).toBe(false);
  });
  test('regression: a bar remounted on a style switch compares with the router index, so Home works from Library', () => {
    const routerIndex = 2; // Library is focused, whatever the bar last heard from the pager (0 after a remount)
    expect(shouldJumpToTab(routerIndex, 0)).toBe(true);
  });
});

describe('nearestTab', () => {
  test('rounds a mid-swipe position to the nearer tab', () => {
    expect(nearestTab(0.4, 3)).toBe(0);
    expect(nearestTab(0.6, 3)).toBe(1);
    expect(nearestTab(1.49, 3)).toBe(1);
  });
  test('clamps overscroll at both ends', () => {
    expect(nearestTab(-0.3, 3)).toBe(0);
    expect(nearestTab(2.4, 3)).toBe(2);
    expect(nearestTab(5, 3)).toBe(2);
    expect(nearestTab(1, 0)).toBe(0);
  });
});
