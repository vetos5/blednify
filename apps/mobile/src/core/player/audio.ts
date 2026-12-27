/**
 * Audio backend used by the engine. Native: expo-audio (ExoPlayer / AVQueuePlayer).
 * Web: `audio.web.ts`, a single-<audio>-element playlist (see there for why not expo-audio's web playlist).
 */
import type { AudioMetadata, AudioPlaylist } from 'expo-audio';
import { Platform } from 'react-native';

import type { SeekRelayItem } from '../stream-quality-pure';
import type { SoundConfig } from './sound-config';

export { nativeCast } from '../../../modules/cast';

export {
  createAudioPlaylist,
  requestNotificationPermissionsAsync,
  setAudioModeAsync,
  type AudioMetadata,
  type AudioPlaylist,
  type AudioPlaylistStatus,
} from 'expo-audio';

export type EditSource = { uri: string; name?: string; headers?: Record<string, string> };
export type PlaylistEdit =
  | { op: 'clear' }
  | { op: 'add'; source: EditSource }
  | { op: 'insert'; index: number; source: EditSource }
  | { op: 'remove'; index: number }
  | { op: 'skipTo'; index: number };

/** Op codes of the patched native `editWindow` (expo-audio patch, AudioPlaylist.kt). */
const OP_CODE = { clear: 0, add: 1, insert: 2, remove: 3, skipTo: 4 } as const;

type PatchedPlaylist = {
  editWindow(ops: number[], sources: EditSource[], metadata: AudioMetadata | null): void;
  setItemGains(gains: Record<string, number>, fade: number): void;
  setSeekRelay(uris: string[], durationsMs: number[], offsetsMs: number[]): void;
  setRoomControls?: (enabled: boolean) => void;
  addListener(event: 'remoteTransport', fn: (e: { playing: boolean }) => void): { remove(): void };
  setSound(json: string): void;
  detachUsbForExternalOutput?(): Promise<void>;
  setCrossfade(from: string[], to: string[], fadeMs: number[]): void;
  addListener(event: 'remoteSkip', fn: (e: { direction: string }) => void): { remove(): void };
  addListener(event: 'remoteSeek', fn: (e: { positionMs: number }) => void): { remove(): void };
};

/**
 * Applies `edits` in one native call (patched expo-audio): no media key or notification button can land half way
 * through, and the lock-screen session stays attached. `metadata` (when the lock screen is active) replaces the
 * lock-screen metadata.
 */
export function editPlaylist(p: AudioPlaylist, edits: PlaylistEdit[], metadata: AudioMetadata | null): void {
  const ops: number[] = [];
  const sources: EditSource[] = [];
  for (const e of edits) {
    ops.push(OP_CODE[e.op], 'index' in e ? e.index : -1);
    if ('source' in e) sources.push(e.source);
  }
  (p as unknown as PatchedPlaylist).editWindow(ops, sources, metadata);
}

/**
 * Hands native the volume of each song in the window (by URI: normalisation gain, 0 < g <= 1) and the sleep timer's fade
 * (patched expo-audio, AudioPlaylist.setItemGains). Native sets `gain * fade` the instant it moves to that song, so a
 * gapless advance doesn't play the first stretch at the previous song's level. Android only (the patch's); elsewhere the
 * engine sets the volume itself, as it always did.
 */
export function setItemGains(p: AudioPlaylist, gains: Record<string, number>, fade: number): void {
  (p as unknown as PatchedPlaylist).setItemGains(gains, fade);
}

/**
 * Speed, pitch, silence skipping and the equalizer / spatial coefficients (patched expo-audio, sound/SoundControl.kt).
 * Android only: the iOS player isn't shipped and has no such hooks.
 */
export function setSoundConfig(p: AudioPlaylist, config: SoundConfig): void {
  if (Platform.OS !== 'android') return;
  (p as unknown as PatchedPlaylist).setSound(JSON.stringify(config));
}

/** Clear the phone's mixer lease before an external output takes over. */
export async function detachUsbForExternalOutput(p: AudioPlaylist): Promise<void> {
  await (p as unknown as PatchedPlaylist).detachUsbForExternalOutput?.();
}

/**
 * The songs of the window that mix into the one after them (by URI) and for how long, so native can start the mix on
 * its own while JS is throttled (patched expo-audio, sound/Crossfader.kt). Android only.
 */
export function setCrossfadePlan(p: AudioPlaylist, plan: { from: string; to: string; ms: number }[]): void {
  if (Platform.OS !== 'android') return;
  (p as unknown as PatchedPlaylist).setCrossfade(
    plan.map((x) => x.from),
    plan.map((x) => x.to),
    plan.map((x) => x.ms),
  );
}

/**
 * Skips from the lock screen / notification / media keys that the native window could not serve (patched
 * expo-audio, PlaylistSessionPlayer.kt).
 */
export function addRemoteSkipListener(p: AudioPlaylist, fn: (direction: 'next' | 'previous') => void): { remove(): void } {
  return (p as unknown as PatchedPlaylist).addListener('remoteSkip', (e) => {
    if (e?.direction === 'next' || e?.direction === 'previous') fn(e.direction);
  });
}

/**
 * Tells native which songs in its window can't be sought by ExoPlayer (a converted Navidrome / Jellyfin stream, by URI;
 * patched expo-audio, AudioPlaylist.setSeekRelay). A seek from the lock screen, notification, Android Auto or a media
 * key on one of them is not applied by ExoPlayer, which would restart the song: it comes to JS as a `remoteSeek` event
 * instead (`addRemoteSeekListener`). For the songs JS can reload at a place (`durationMs` > 0) native also shows the
 * song's length, its own clock (`offsetMs` + the stream's position) and a seek bar to the session. Android only.
 */
export function setSeekRelay(p: AudioPlaylist, items: SeekRelayItem[]): void {
  (p as unknown as PatchedPlaylist).setSeekRelay(
    items.map((i) => i.uri),
    items.map((i) => i.durationMs),
    items.map((i) => i.offsetMs),
  );
}

/** Seeks from outside the app on a song `setSeekRelay` named; `positionMs` is a place in the song (the session's clock, see `setSeekRelay`). */
export function addRemoteSeekListener(p: AudioPlaylist, fn: (positionMs: number) => void): { remove(): void } {
  return (p as unknown as PatchedPlaylist).addListener('remoteSeek', (e) => {
    if (typeof e?.positionMs === 'number' && Number.isFinite(e.positionMs)) fn(e.positionMs);
  });
}

export function setRoomControls(p: AudioPlaylist, enabled: boolean): void {
  (p as unknown as PatchedPlaylist).setRoomControls?.(enabled);
}

export function addRemoteTransportListener(p: AudioPlaylist, fn: (playing: boolean) => void): { remove(): void } {
  const playlist = p as unknown as PatchedPlaylist;
  if (!playlist.setRoomControls) return { remove() {} };
  return playlist.addListener('remoteTransport', (e) => {
    if (typeof e?.playing === 'boolean') fn(e.playing);
  });
}
