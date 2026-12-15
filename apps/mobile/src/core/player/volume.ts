/**
 * Output volume. Native apps use the hardware volume keys, so this is a no-op there; the web build
 * (`volume.web.ts`) drives the page's <audio> element.
 */
import { create } from 'zustand';

export type VolumeState = { volume: number; muted: boolean };

export const volumeSupported = false;
/** Native sets the player's own volume, so a level (normalisation, the sleep fade) can always be set. */
export const gainSupported = true;
export const volumeStore = create<VolumeState>(() => ({ volume: 1, muted: false }));

export function setVolume(_volume: number) {}
export function toggleMute() {}
/** Sleep-timer fade on the web; native fades the player's own volume instead (engine.ts). */
export function setFadeGain(_gain: number) {}
/** Web: starts listening for the first tap that unlocks the iPhone's gain. Nothing to do on native. */
export function armLevelControl() {}
