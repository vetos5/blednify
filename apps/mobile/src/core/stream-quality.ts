/**
 * The streaming and download quality in force right now: the saved choices (Settings → Playback / Downloads) and
 * the current network (kept up to date by net-kind.ts). Stream URLs are built from this (`trackStreamUrl`), by the player, downloads and Android
 * Auto alike, so every route to a stream agrees.
 */
import { Platform } from 'react-native';

import { settingsStore } from './settings';
import { subsonicSeeksByOffset } from './subsonic-flavor';
import { defaultMobileQuality, downloadKbps, kbpsOf, pickStreamQuality, type NetKind, type StreamQuality } from './stream-quality-pure';

let kind: NetKind = 'unknown';
const listeners = new Set<() => void>();

/** The network changed (fed by net-kind.ts, which owns the expo-network subscription). */
export function setNetKind(next: NetKind): void {
  if (next === kind) return;
  kind = next;
  for (const l of listeners) l();
}

/** The network the phone is on right now ('unknown' until the first answer, and offline). */
export const currentNetKind = (): NetKind => kind;

/** Called when the network kind changes (the player re-plans the songs still to come). Returns an unsubscribe. */
export function onNetKindChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

export function currentStreamQuality(): StreamQuality {
  const s = settingsStore.getState();
  const web = Platform.OS === 'web';
  return pickStreamQuality(web ? 'wifi' : currentNetKind(), { wifi: web ? s.streamQualityWeb : s.streamQualityWifi, mobile: s.streamQualityMobile ?? defaultMobileQuality(s.serverKind ?? 'blednify', subsonicSeeksByOffset()) }, web);
}

/** kbps to ask for when streaming now; null = the original file. */
export const currentStreamKbps = (): number | null => kbpsOf(currentStreamQuality());

/** kbps to ask for when downloading; null = the original file. */
export const currentDownloadKbps = (): number | null => {
  return downloadKbps(settingsStore.getState().downloadQuality);
};
