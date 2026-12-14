/**
 * Cold-start marks for `tools/perf/measure.sh` (step `ttc`): one logcat line per mark, once per process, e.g.
 * `ReactNativeJS: [perf] home-content +812ms`. The number is milliseconds since this module ran (the first thing the
 * bundle evaluates, index.ts), the logcat time stamp gives the rest. No data, no network, three lines.
 *
 *   js-start         the bundle began evaluating (native start-up is over)
 *   bundle-evaluated every module the entry needs has run (index.ts, after its imports)
 *   root-layout      the root layout committed (expo-router hides the splash soon after: the activity's first frame)
 *   home-content     Home drew something real: the welcome card, or recent / liked / local / server songs
 */
const startedAt = Date.now();
const marked = new Set<string>();

export function perfMark(name: string): void {
  // Browsers (the web app and the desktop layout) have their own tools.
  if (typeof document !== 'undefined' || marked.has(name)) return;
  marked.add(name);
  console.log(`[perf] ${name} +${Date.now() - startedAt}ms`);
}

perfMark('js-start');
