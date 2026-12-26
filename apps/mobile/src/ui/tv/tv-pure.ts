/**
 * Android TV decisions that need no device: the screen's margins, what a remote's keys do on the player, and what
 * a TV leaves out.
 */

/** A TV may crop the edges of the picture: nothing that matters sits in this margin. */
export const OVERSCAN = { x: 48, y: 27 } as const;
/** The navigation rail's items, beside the left overscan margin. */
export const TV_RAIL_ITEMS_WIDTH = 92;
export const TV_RAIL_WIDTH = OVERSCAN.x + TV_RAIL_ITEMS_WIDTH;
/** Text is read from three metres. */
export const TV_TYPE_SCALE = 1.15;
export const TV_ROW_HEIGHT = 72;

/** Screens that take the whole picture: no rail beside them, and their own margin on the left. */
const FULL_SCREEN = new Set(['player', 'lyrics', 'wrapped']);

export const hasRail = (route: string) => !FULL_SCREEN.has(route);

/** What a screen keeps clear on a TV. Beside the rail the left margin is the rail's. */
export function tvInsets(route: string): { top: number; bottom: number; left: number; right: number } {
  return { top: OVERSCAN.y, bottom: OVERSCAN.y, left: hasRail(route) ? 0 : OVERSCAN.x, right: OVERSCAN.x };
}

/**
 * How far one press of left or right moves the song. `repeat` counts the key's auto-repeats, so holding the key
 * speeds up; a short song never jumps by more than a twentieth of itself (and never less than 5 s).
 */
export function seekStep(repeat: number, durationMs: number): number {
  const step = repeat < 4 ? 5_000 : repeat < 12 ? 10_000 : repeat < 24 ? 30_000 : 60_000;
  return Math.min(step, Math.max(5_000, Math.round(durationMs / 20)));
}

/** Where the bar is after the key: inside the song, a second short of its end. */
export function seekTarget(fromMs: number, direction: -1 | 1, repeat: number, durationMs: number): number {
  const to = fromMs + direction * seekStep(repeat, durationMs);
  return Math.max(0, Math.min(Math.max(0, durationMs - 1_000), to));
}

/** Seconds without a key before the player puts its controls away, and before it dims for the screen's sake. */
export const CONTROLS_HIDE_MS = 6_000;
export const DIM_AFTER_MS = 45_000;
/** Against burn-in the still parts move a few points every so often while music plays. */
export const DRIFT_EVERY_MS = 30_000;
const DRIFT = [
  [0, 0],
  [6, 3],
  [2, 7],
  [-6, 4],
  [-4, -5],
  [5, -3],
] as const;

export function driftAt(step: number): { x: number; y: number } {
  const [x, y] = DRIFT[((step % DRIFT.length) + DRIFT.length) % DRIFT.length]!;
  return { x, y };
}

export type PlayerIdle = 'active' | 'hidden' | 'dimmed';

/** What the player shows after `idleMs` without a key. Controls stay while paused: the person is deciding. */
export function playerIdle(idleMs: number, playing: boolean): PlayerIdle {
  if (idleMs >= DIM_AFTER_MS) return 'dimmed';
  return playing && idleMs >= CONTROLS_HIDE_MS ? 'hidden' : 'active';
}

/** The keys the player takes for itself: the first press on hidden controls only wakes them. */
export function playerCaptures(idle: PlayerIdle, seekFocused: boolean): string[] {
  if (idle !== 'active') return ['left', 'right', 'up', 'down', 'menu'];
  return seekFocused ? ['left', 'right', 'menu'] : ['menu'];
}
