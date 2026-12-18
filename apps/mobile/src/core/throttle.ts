/**
 * Lets `job` run at most once every `gapMs`: a call inside the gap does nothing. For work a screen asks for each time it
 * comes into view (a server check), where asking again a moment later would only cost battery and data.
 */
export function throttled(job: () => void, gapMs: number, now: () => number = Date.now): () => boolean {
  let last = -Infinity;
  return () => {
    const t = now();
    if (t - last < gapMs) return false;
    last = t;
    job();
    return true;
  };
}
