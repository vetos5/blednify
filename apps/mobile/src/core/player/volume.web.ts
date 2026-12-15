/** Web output volume: applied to the shared <audio> element and remembered across visits. */
import { create } from 'zustand';

import { kv } from '../settings';
import { audioElement } from './audio.web';
import { armGainGraph, canSetLevel, onGraphReady, setGraphLevel } from './gain-graph.web';

export type VolumeState = { volume: number; muted: boolean };

const KEY = 'player.volume.v1';

function load(): VolumeState {
  try {
    const raw = kv.getString(KEY);
    if (raw) {
      const v = JSON.parse(raw) as Partial<VolumeState>;
      const volume = typeof v.volume === 'number' && Number.isFinite(v.volume) ? Math.min(1, Math.max(0, v.volume)) : 1;
      return { volume, muted: v.muted === true };
    }
  } catch {
    // Corrupt value: fall back to full volume.
  }
  return { volume: 1, muted: false };
}

export const volumeSupported = true;
/** The page can set a level (volume, normalisation, the sleep fade): not on an iPhone that has no Web Audio. */
export const gainSupported = canSetLevel();
export const volumeStore = create<VolumeState>(load);

/** Sleep-timer fade (engine.ts): scales the output without touching the user's volume or what is saved. */
let fadeGain = 1;

function apply({ volume, muted }: VolumeState) {
  if (typeof document === 'undefined') return;
  const el = audioElement();
  // Perceptual curve: a linear gain makes the top half of the slider sound the same.
  const level = volume * volume * fadeGain;
  // Safari on iPhone ignores the element's volume: the level is a Web Audio gain there (gain-graph.web.ts), and the element stays at full.
  if (!muted && setGraphLevel(el, level)) {
    el.volume = 1;
    el.muted = false;
    return;
  }
  el.volume = level;
  el.muted = muted;
  // A routed element is silenced through the gain, whatever its own muted says.
  if (muted) setGraphLevel(el, 0);
}

apply(volumeStore.getState());
onGraphReady(() => apply(volumeStore.getState()));
/** Startup hook: listen for the first tap now, not when the volume is first read (see gain-graph.web.ts). */
export const armLevelControl = armGainGraph;
// A new source may be the first one the element can be routed for (same origin), so look again when it starts loading.
if (typeof document !== 'undefined') audioElement().addEventListener('loadstart', () => apply(volumeStore.getState()));
volumeStore.subscribe((s) => {
  apply(s);
  kv.set(KEY, JSON.stringify(s));
});

export function setVolume(volume: number) {
  const v = Math.min(1, Math.max(0, volume));
  // Dragging up from silence unmutes, like every desktop player.
  volumeStore.setState({ volume: v, muted: v === 0 ? volumeStore.getState().muted : false });
}

export function toggleMute() {
  const { muted, volume } = volumeStore.getState();
  if (muted || volume === 0) volumeStore.setState({ muted: false, volume: volume === 0 ? 0.5 : volume });
  else volumeStore.setState({ muted: true });
}

export function setFadeGain(gain: number) {
  const g = Math.min(1, Math.max(0, gain));
  if (g === fadeGain) return;
  fadeGain = g;
  apply(volumeStore.getState());
}
