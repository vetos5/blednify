/** What the player is told about Settings → Sound, built from the saved settings. Pure (test/sound.test.ts). */
import { effectsOf, nativeDsp, type Effects, type NativeDsp } from '../sound-dsp-pure';
import { playbackParams, type SoundSettings } from '../sound-pure';

export type SoundConfig = {
  bitPerfectUsb: boolean;
  speed: number;
  /** Frequency ratio (1 = as recorded). */
  pitch: number;
  skipSilence: boolean;
  /** The Android processor's coefficients; null = no processing, and no processor in the audio path. */
  dsp: NativeDsp | null;
  /** The same effects for the web, which builds Web Audio nodes from them. */
  effects: Effects | null;
  keepPitch: boolean;
};

export function soundConfig(s: SoundSettings, os: string): SoundConfig {
  const effects = effectsOf(s);
  return {
    bitPerfectUsb: os === 'android' && s.bitPerfectUsb,
    ...playbackParams(s),
    skipSilence: s.skipSilence,
    // Coefficients for every sample rate are only worth making where something reads them.
    dsp: os === 'android' ? nativeDsp(effects) : null,
    effects: os === 'web' ? effects : null,
    keepPitch: s.keepPitch,
  };
}

/** The settings the config depends on: unchanged, the player needn't be told again. */
export const soundKey = (s: SoundSettings): string =>
  JSON.stringify([s.bitPerfectUsb, s.speed, s.pitch, s.keepPitch, s.skipSilence, effectsOf(s)]);
