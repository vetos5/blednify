/**
 * Feeds the current network (Wi-Fi / wired / mobile data) to stream-quality.ts and, in the app, tells the address at
 * home (server-route.ts) when to check again. Started by the player engine, which loads in the app and in Android
 * Auto's headless start alike, before any stream URL is built.
 */
import { addNetworkStateListener, getNetworkStateAsync, type NetworkState } from 'expo-network';
import { AppState, Platform } from 'react-native';

import { configureServerRoute, recheckServerRoute, setRouteNetwork } from './server-route';
import { getServerBase, settingsStore } from './settings';
import { setNetKind } from './stream-quality';
import { netKindOf } from './stream-quality-pure';

const FOREGROUND_RECHECK_MS = 60_000;
/** Android reports capability changes (signal strength and the like) again and again: at most one quiet check in this long. */
const QUIET_RECHECK_MS = 10_000;

let started = false;

export function watchNetKind(): void {
  if (started) return;
  started = true;
  const native = Platform.OS !== 'web';
  let seen: string | null = null;
  let quiet: ReturnType<typeof setTimeout> | null = null;

  const setNetwork = (s: NetworkState) => {
    const kind = s.isConnected === false ? 'unknown' : netKindOf(s.type);
    setNetKind(kind);
    if (!native) return;
    setRouteNetwork(kind);
    const next = `${s.type}|${s.isConnected}|${s.isInternetReachable}`;
    if (next !== seen) {
      seen = next;
      void recheckServerRoute();
    } else {
      // The same kind of network, or possibly another one of it: ask again without dropping the current choice.
      quiet ??= setTimeout(() => {
        quiet = null;
        void recheckServerRoute({ keep: true });
      }, QUIET_RECHECK_MS);
    }
  };

  if (native) {
    const configure = () => {
      const { homeRoute, homeKey, serverKind } = settingsStore.getState();
      void configureServerRoute(getServerBase(), homeRoute?.kind === serverKind ? homeRoute : null, homeKey ?? '');
    };
    configure();
    settingsStore.subscribe((next, prev) => {
      if (next.homeRoute !== prev.homeRoute || next.serverUrl !== prev.serverUrl || next.serverKind !== prev.serverKind) configure();
    });
    let awayAt = 0;
    AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        if (awayAt && Date.now() - awayAt >= FOREGROUND_RECHECK_MS) void recheckServerRoute();
        awayAt = 0;
      } else {
        awayAt ||= Date.now();
      }
    });
  }
  try {
    let changed = false;
    addNetworkStateListener((s) => {
      changed = true;
      setNetwork(s);
    });
    void getNetworkStateAsync().then((s) => { if (!changed) setNetwork(s); }, () => undefined);
  } catch {
    // No network module: keep the default stream-quality decision.
  }
}
