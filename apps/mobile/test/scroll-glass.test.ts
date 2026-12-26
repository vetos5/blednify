import { expect, test } from 'bun:test';

import { movingList, onGlassListScroll } from '../src/ui/scroll-glass';

test('a burst of scroll events disables blur once and restores it after the last event', async () => {
  const states: boolean[] = [];
  const unsubscribe = movingList.subscribe((value) => states.push(value));
  try {
    expect(movingList.getState()).toBe(false);
    onGlassListScroll();
    onGlassListScroll();
    expect(states).toEqual([true]);
    await Bun.sleep(130);
    onGlassListScroll();
    await Bun.sleep(100);
    expect(movingList.getState()).toBe(true);
    await Bun.sleep(140);
    expect(states).toEqual([true, false]);
  } finally {
    unsubscribe();
  }
});
