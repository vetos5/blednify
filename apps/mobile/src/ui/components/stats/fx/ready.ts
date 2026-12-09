import { useSyncExternalStore } from 'react';

import { getFxRuntime, loadFxRuntime } from './runtime';

type Status = 'idle' | 'loading' | 'ready' | 'failed';

let status: Status = getFxRuntime() ? 'ready' : 'idle';
const listeners = new Set<() => void>();

function set(next: Status) {
  status = next;
  for (const l of listeners) l();
}

/** Starts loading Skia if nothing has yet; resolves to whether it is usable. */
export function ensureFx(): Promise<boolean> {
  if (status === 'ready') return Promise.resolve(true);
  if (status === 'idle') set('loading');
  return loadFxRuntime().then((rt) => {
    set(rt ? 'ready' : 'failed');
    return rt !== null;
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (status === 'idle') void ensureFx();
  return () => {
    listeners.delete(listener);
  };
}

const snapshot = () => status === 'ready';

/** Web: lazily loads CanvasKit once (wasm as a hashed Metro asset, LoadSkiaWeb({ locateFile })); native: always true.
 *  False while loading or if it failed. */
export function useFxReady(): boolean {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
