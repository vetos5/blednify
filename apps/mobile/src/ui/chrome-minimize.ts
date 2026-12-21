import { create } from 'zustand';

// Minimize-on-scroll of Apple's tab bar (iOS 26): scrolling a page down folds the bar into its active tab's icon with the
// mini player beside it; scrolling up, reaching the top, or tapping brings it back. Web (Liquid Glass) only.
//
// Screens never report their scrolling: one capture-phase listener on the document hears every scroller (scroll events don't
// bubble, but they can be captured), so no page needed a change.

/** The pure rule: scroll state per scroller, and what the latest position makes of it. */
export type ScrollState = { top: number; run: number; minimized: boolean };

/** Downward travel (px) in one direction before the bar folds, and upward travel before it returns. */
export const FOLD_AFTER = 32;
export const UNFOLD_AFTER = 14;
/** The bar never folds above this scroll offset (the page's header is still on screen), and always unfolds under it. */
export const FOLD_MIN_TOP = 72;
export const AT_TOP = 8;

export const initialScroll = (top = 0): ScrollState => ({ top, run: 0, minimized: false });

/**
 * `top` is the scroller's scrollTop and `max` its largest scrollTop. Each change of direction restarts the distance
 * travelled; rubber-banding past either end is not a direction (Safari reports a bounce back as scrolling up).
 */
export function scrollIntent(prev: ScrollState, top: number, max: number): ScrollState {
  const delta = top - prev.top;
  if (delta === 0) return prev;
  const bounced = prev.top > max || top > max || prev.top < 0 || top < 0;
  if (top <= AT_TOP) return { top, run: 0, minimized: false };
  if (bounced) return { ...prev, top };
  const run = Math.sign(delta) === Math.sign(prev.run) ? prev.run + delta : delta;
  let minimized = prev.minimized;
  if (run >= FOLD_AFTER && top >= FOLD_MIN_TOP) minimized = true;
  else if (run <= -UNFOLD_AFTER) minimized = false;
  return { top, run, minimized };
}

/** Whether the tab bar is folded. Reset (`set(false)`) whenever the page changes. */
export const minimizeStore = create<{ minimized: boolean; set: (minimized: boolean) => void }>((set) => ({
  minimized: false,
  set: (minimized) => set((s) => (s.minimized === minimized ? s : { minimized })),
}));

/** Pages that barely scroll don't fold the bar: there is nothing to get out of the way of. */
const MIN_SCROLLABLE = 160;

/** Starts listening to every scroller on the page; returns the stop function. No-op off the web. */
export function trackScrolling(): () => void {
  if (typeof document === 'undefined') return () => {};
  const states = new WeakMap<Element, ScrollState>();
  const onScroll = (e: Event) => {
    const t = e.target;
    const el = t instanceof Element ? t : t === document ? document.scrollingElement : null;
    if (!el) return;
    const max = el.scrollHeight - el.clientHeight;
    if (max < MIN_SCROLLABLE) return;
    const prev = states.get(el) ?? initialScroll(el.scrollTop);
    const next = scrollIntent(prev, el.scrollTop, max);
    states.set(el, next);
    if (next.minimized !== prev.minimized) minimizeStore.getState().set(next.minimized);
  };
  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  return () => document.removeEventListener('scroll', onScroll, { capture: true });
}
