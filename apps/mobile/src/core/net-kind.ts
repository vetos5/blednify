/**
 * Feeds the current network (Wi-Fi / wired / mobile data) to stream-quality.ts. Started by the player engine, which
 * loads in the app and in Android Auto's headless start alike, before any stream URL is built.
 */
import { addNetworkStateListener, getNetworkStateAsync, type NetworkState } from 'expo-network';

import { setNetKind } from './stream-quality';
import { netKindOf } from './stream-quality-pure';

const apply = (s: NetworkState) => setNetKind(s.isConnected === false ? 'unknown' : netKindOf(s.type));

let started = false;

export function watchNetKind(): void {
  if (started) return;
  started = true;
  try {
    addNetworkStateListener(apply);
    void getNetworkStateAsync().then(apply, () => undefined);
  } catch {
    // no network module: stays 'unknown', which picks the lower of the two choices
  }
}
