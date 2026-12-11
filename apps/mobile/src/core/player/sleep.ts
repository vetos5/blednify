/**
 * Sleep timer rules, pure (no native or React imports) so they are unit-tested (test/sleep.test.ts). The engine
 * (engine.ts, "Sleep timer") holds the armed timer and calls `sleepStep` on every player status event: on Android,
 * JS timers stop while the screen is off or the app runs headless for Android Auto, but status events keep coming
 * while audio plays, so they are the clock. A JS timeout only covers the foreground (a paused player sends none).
 */

/** A timed stop (`deadline` in ms since epoch) or a stop when the song playing ends. */
export type SleepTimer = { kind: 'time'; deadline: number } | { kind: 'endOfSong' };

export const SLEEP_PRESETS_MIN = [5, 15, 30, 45, 60] as const;
export const SLEEP_EXTEND_MIN = [5, 15] as const;
/** The volume fades out over the last FADE_MS before the deadline. */
export const SLEEP_FADE_MS = 10_000;

export function armSleep(minutes: number, now: number): SleepTimer {
  return { kind: 'time', deadline: now + minutes * 60_000 };
}

/**
 * Adds time to a timed stop. Counted from now when the deadline already passed (a fade under way), so the
 * extension is never swallowed by the overdue part. "End of song" has no clock to extend.
 */
export function extendSleep(t: SleepTimer, minutes: number, now: number): SleepTimer {
  if (t.kind !== 'time') return t;
  return { kind: 'time', deadline: Math.max(t.deadline, now) + minutes * 60_000 };
}

/** Time left on a timed stop, never negative; null for "end of song". */
export function sleepRemainingMs(t: SleepTimer, now: number): number | null {
  return t.kind === 'time' ? Math.max(0, t.deadline - now) : null;
}

/**
 * Output gain at `remainingMs` before the deadline: 1 until the fade starts, then down to 0. Squared, because a
 * linear amplitude ramp sounds level for most of the fade and then drops off at the end.
 */
export function fadeGain(remainingMs: number): number {
  if (remainingMs >= SLEEP_FADE_MS) return 1;
  if (remainingMs <= 0) return 0;
  const x = remainingMs / SLEEP_FADE_MS;
  return x * x;
}

/**
 * What a clock tick means for the timer.
 * - `run`: keep playing at `gain` (1 outside the fade).
 * - `fire`: the fade is over while playing: pause now, then restore the volume.
 * - `lapse`: the deadline passed while nothing played (paused by hand): the timer just ends; playing again later
 *   must not be cut off by a timer that ran out an hour ago.
 * `active` is whether the player plays (or means to) now; `wasActive` is what the previous tick saw, so a resume
 * after the deadline counts as a lapse rather than a fire.
 */
export type SleepStep = { kind: 'run'; gain: number } | { kind: 'fire' } | { kind: 'lapse' };

export function sleepStep(t: SleepTimer, now: number, active: boolean, wasActive: boolean): SleepStep {
  if (t.kind !== 'time') return { kind: 'run', gain: 1 };
  const left = t.deadline - now;
  if (left > 0) return { kind: 'run', gain: active ? fadeGain(left) : 1 };
  return active && wasActive ? { kind: 'fire' } : { kind: 'lapse' };
}

/**
 * What happens when the song playing ends. With "end of song" armed the player stops on the song that follows
 * (`next`, or null at the end of the queue), so Play resumes there; otherwise it advances as usual.
 */
export type SongEnd = { kind: 'advance' } | { kind: 'stop'; at: number | null };

export function songEndAction(t: SleepTimer | null, next: number | null): SongEnd {
  return t?.kind === 'endOfSong' ? { kind: 'stop', at: next } : { kind: 'advance' };
}

/**
 * Whether native may chain songs after the current one. With "end of song" armed the native window ends at the
 * current song (and repeat-one doesn't loop it), so native stops there by itself even while JS is throttled, instead
 * of starting the next song and relying on JS to pause it.
 */
export function chainsNext(t: SleepTimer | null): boolean {
  return t?.kind !== 'endOfSong';
}

/** `23:41` / `1:00:00` left, rounded up so the label reaches 0:00 only when the timer fires. */
export function formatSleepLeft(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const p = (n: number) => (n < 10 ? `0${n}` : String(n));
  return h > 0 ? `${h}:${p(m)}:${p(s)}` : `${m}:${p(s)}`;
}
