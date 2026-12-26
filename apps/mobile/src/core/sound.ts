/**
 * The sound settings store (Settings → Sound), persisted as one JSON value. What each setting means and its limits are
 * in sound-pure.ts; the engine hands the result to the player (core/player/engine.ts, "Sound").
 */
import { Platform } from 'react-native';
import { create, useStore } from 'zustand';

import { normalizeServerUrl } from './hosts';
import { kv, settingsStore } from './settings';
import { graphicFrom } from './sound-dsp-pure';
import type { ParsedEq } from './sound-autoeq-pure';
import {
  clampCrossfade,
  clampGain,
  clampPitch,
  clampSpeed,
  currentCurve,
  DEFAULT_SOUND,
  freeEqName,
  isPresetId,
  MANUAL_EQ,
  MAX_SAVED_EQS,
  parseSound,
  soundSupport,
  type EqCurve,
  type SoundSettings,
  type SoundSupport,
  type Spatial,
} from './sound-pure';

const KEY = 'settings.sound.v1';

export const soundStore = create<SoundSettings>(() => parseSound(kv.getString(KEY)));

export function setSound(patch: Partial<SoundSettings>): void {
  const next = { ...soundStore.getState(), ...patch };
  kv.set(KEY, JSON.stringify(next));
  soundStore.setState(next);
}

export function useSound<T>(selector: (s: SoundSettings) => T): T {
  return useStore(soundStore, selector);
}

export const setEqOn = (eqOn: boolean): void => setSound({ eqOn });
/** Picks a preset or a saved curve, and turns the equalizer on. */
export const selectEq = (eqId: string): void => setSound({ eqId, eqOn: true });

/** A slider was moved: what is playing now becomes the manual curve with that one change. */
function editCurve(change: (c: Extract<EqCurve, { kind: 'graphic' }>) => void): void {
  const cur = currentCurve(soundStore.getState());
  const next: Extract<EqCurve, { kind: 'graphic' }> = { kind: 'graphic', preamp: Math.max(-12, Math.min(0, cur.preamp)), bands: graphicFrom(cur) };
  change(next);
  setSound({ manual: next, eqId: MANUAL_EQ, eqOn: true });
}

export const setBand = (index: number, db: number): void => editCurve((c) => void (c.bands[index] = clampGain(db)));
export const setPreamp = (db: number): void => {
  const s = soundStore.getState();
  const cur = currentCurve(s);
  // A parametric curve keeps its filters: only its preamp moves.
  if (cur.kind === 'parametric') setSound({ manual: { ...cur, preamp: Math.min(0, clampGain(db)) }, eqId: MANUAL_EQ, eqOn: true });
  else editCurve((c) => void (c.preamp = Math.min(0, clampGain(db))));
};
/** Turns a parametric curve into the ten sliders (read at the band frequencies). */
export const toSliders = (): void => editCurve(() => {});

const newEqId = (saved: SoundSettings['saved']): string => {
  let n = saved.length + 1;
  while (saved.some((s) => s.id === `eq-${n}`)) n++;
  return `eq-${n}`;
};

function addEq(wanted: string, curve: EqCurve): string | null {
  const { saved } = soundStore.getState();
  if (saved.length >= MAX_SAVED_EQS) return null;
  const id = newEqId(saved);
  setSound({ saved: [...saved, { id, name: freeEqName(wanted, saved), curve }], eqId: id, eqOn: true });
  return id;
}

/** Saves the curve in force under `name` and selects it; null when there are MAX_SAVED_EQS already. */
export const saveEq = (name: string): string | null => addEq(name, currentCurve(soundStore.getState()));
/** Saves an imported AutoEq curve and selects it. */
export const importEq = (name: string, parsed: ParsedEq): string | null => addEq(name, parsed.curve);

/** Removes a saved curve; the one in force gives way to Flat. */
export function deleteEq(id: string): void {
  if (isPresetId(id)) return;
  const { saved, eqId } = soundStore.getState();
  setSound({ saved: saved.filter((s) => s.id !== id), ...(eqId === id ? { eqId: DEFAULT_SOUND.eqId } : null) });
}

export const setSpatial = (spatial: Spatial): void => setSound({ spatial });
export const setSpeed = (v: number): void => setSound({ speed: clampSpeed(v) });
export const setPitch = (v: number): void => setSound({ pitch: clampPitch(v) });
export const setKeepPitch = (keepPitch: boolean): void => setSound({ keepPitch });
export const setSkipSilence = (skipSilence: boolean): void => setSound({ skipSilence });
export const setCrossfade = (v: number): void => setSound({ crossfadeSec: clampCrossfade(v) });
export const setAlbumGapless = (albumGapless: boolean): void => setSound({ albumGapless });
/** Everything off again; saved curves are kept. */
export const resetSound = (): void => setSound({ ...DEFAULT_SOUND, saved: soundStore.getState().saved });

const hasWebAudio = (): boolean =>
  typeof window !== 'undefined' && !!((window as { AudioContext?: unknown }).AudioContext ?? (window as { webkitAudioContext?: unknown }).webkitAudioContext);

function sameOrigin(serverUrl: string): boolean {
  if (typeof location === 'undefined') return false;
  try {
    return new URL(normalizeServerUrl(serverUrl) || location.href, location.href).origin === location.origin;
  } catch {
    return false;
  }
}

function supportFor(serverUrl: string): SoundSupport {
  return soundSupport({ os: Platform.OS, webAudio: hasWebAudio(), sameOriginServer: Platform.OS === 'web' && sameOrigin(serverUrl) });
}

/** What this device can do, following the server address (the web's effects only work on its own server's songs). */
export function useSoundSupport(): SoundSupport {
  return supportFor(useStore(settingsStore, (s) => s.serverUrl));
}
