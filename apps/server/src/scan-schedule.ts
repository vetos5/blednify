/** The part of `Scanner` the schedule needs (a fake in tests). */
export type Scannable = { readonly scanning: boolean; scan(): Promise<unknown> };

/**
 * Rescans every `everyMin` minutes so music copied into the folder shows up without a manual rescan; the scan is
 * incremental (size + mtime), so an idle library costs one directory walk. A tick is skipped while a scan is still
 * running (a big first index, an upload-triggered or manual rescan), never queued behind it. `everyMin` 0 = off.
 * Returns the timer (null when off). The timer is unref'd: it never keeps the process alive.
 */
export function startPeriodicScan(
  scanner: Scannable,
  everyMin: number,
  onError: (err: unknown) => void = (err) => console.error("[scan] periodic scan failed:", err),
  /** Test hook: the tick length in milliseconds. */
  tickMs = everyMin * 60_000,
): ReturnType<typeof setInterval> | null {
  if (everyMin <= 0) return null;
  const timer = setInterval(() => {
    if (scanner.scanning) return;
    scanner.scan().catch(onError);
  }, tickMs);
  timer.unref?.();
  return timer;
}
