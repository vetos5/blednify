import { createStore } from 'zustand/vanilla';

// Expressive on Android blurs the entire scrolling surface once for each pill.
// Only the pills subscribe. A short quiet period also covers flings and interrupted
// gestures, where an end event alone can leave the glass permanently opaque.
export const movingList = createStore<boolean>(() => false);
let restore: ReturnType<typeof setTimeout> | undefined;

export function onGlassListScroll() {
  if (!movingList.getState()) movingList.setState(true);
  clearTimeout(restore);
  restore = setTimeout(() => {
    restore = undefined;
    movingList.setState(false);
  }, 200);
}
