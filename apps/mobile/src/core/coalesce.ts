/**
 * Wraps an async job so that calls while it runs don't start a second one: they share the running promise, and the job
 * runs once more after it (however many calls came in), so a change made mid-run is never missed. A job that throws
 * ends the whole run (the caller sees the rejection) and the next call starts fresh.
 */
export function coalesce(job: () => Promise<void>): () => Promise<void> {
  let running: Promise<void> | null = null;
  let again = false;
  return () => {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        await job();
      } while (again);
    })().finally(() => {
      running = null;
    });
    return running;
  };
}
