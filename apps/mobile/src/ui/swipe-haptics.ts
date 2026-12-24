import { swipeHapticsStore } from '@/core';

import { haptics } from './haptics';

/** How long after a press on a tab the pager may still be moving because of it. */
const PRESS_MS = 800;
let pressedAt = 0;

/** A tab was pressed: the tab change that follows is a tap, not a swipe. */
export function tabPressed(): void {
  pressedAt = Date.now();
}

/** The tick of a tab change. Settings → Navigation and effects silences the ones a swipe made; a press always ticks. */
export function tabTick(): void {
  if (swipeHapticsStore.getState().on || Date.now() - pressedAt < PRESS_MS) haptics.select();
}

/** The tap felt when a swipe on the mini player skips a song. */
export function skipTick(): void {
  if (swipeHapticsStore.getState().on) haptics.tap();
}
