// Pure rules for the tab bars (see components/TabBar.tsx), free of React so they can be tested.

/**
 * A tab press navigates whenever the pressed tab is not the router's focused one. The bar must compare against
 * the navigator's own index, never a copy of its own: a copy (seeded at mount, fed by pager events) went stale
 * when the bar remounted, and then pressing the tab the screen was really on - or the one it wasn't - did nothing.
 */
export function shouldJumpToTab(focusedIndex: number, pressedIndex: number): boolean {
  return pressedIndex !== focusedIndex;
}

/** The tab a live pager position is nearest to, clamped to the tabs that exist (overscroll at the ends). */
export function nearestTab(position: number, count: number): number {
  return Math.min(Math.max(Math.round(position), 0), Math.max(0, count - 1));
}
