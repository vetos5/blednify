/**
 * The filter math behind the equalizer and the spatial sound, pure and unit-tested (test/sound-dsp.test.ts). One
 * implementation for both platforms: Android gets ready-made coefficients for every sample rate it may play at (the
 * Kotlin processor only runs them, see SoundProcessor.kt in the expo-audio patch), the web gets the same filters as
 * Web Audio nodes (core/player/effects.web.ts).
 */
import { BAND_FREQS, currentCurve, type EqCurve, type Filter, type SoundSettings, type Spatial } from './sound-pure';

/** Sample rates Android coefficients are made for; a file at any other one uses the nearest. */
export const SAMPLE_RATES = [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000, 88200, 96000, 176400, 192000];

/** Octave-wide peaking filters for the graphic bands. */
export const BAND_Q = 1.41;
/** The shelf slope Web Audio's shelves and Equalizer APO's defaults use. */
export const SHELF_Q = Math.SQRT1_2;

/** A normalised biquad: y = b0·x + b1·x₁ + b2·x₂ − a1·y₁ − a2·y₂. */
export type Biquad = [b0: number, b1: number, b2: number, a1: number, a2: number];
export const IDENTITY: Biquad = [1, 0, 0, 0, 0];

/** RBJ "Audio EQ Cookbook" peaking and shelving filters. */
export function biquad(f: Filter, sampleRate: number): Biquad {
  // At or above Nyquist there is nothing to filter (a 16 kHz band on a 22 kHz file).
  if (f.gain === 0 || f.fc >= sampleRate * 0.49) return IDENTITY;
  const A = 10 ** (f.gain / 40);
  const w = (2 * Math.PI * f.fc) / sampleRate;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * f.q);
  let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
  if (f.type === 'PK') {
    b0 = 1 + alpha * A;
    b1 = -2 * cos;
    b2 = 1 - alpha * A;
    a0 = 1 + alpha / A;
    a1 = -2 * cos;
    a2 = 1 - alpha / A;
  } else {
    const s = 2 * Math.sqrt(A) * alpha;
    // The high shelf is the low shelf mirrored: the cosine terms change sign.
    const k = f.type === 'LSC' ? 1 : -1;
    b0 = A * (A + 1 - k * (A - 1) * cos + s);
    b1 = k * 2 * A * (A - 1 - k * (A + 1) * cos);
    b2 = A * (A + 1 - k * (A - 1) * cos - s);
    a0 = A + 1 + k * (A - 1) * cos + s;
    a1 = k * -2 * (A - 1 + k * (A + 1) * cos);
    a2 = A + 1 + k * (A - 1) * cos - s;
  }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}

type Complex = [re: number, im: number];
const mul = ([a, b]: Complex, [c, d]: Complex): Complex => [a * c - b * d, a * d + b * c];

/** The complex response of one biquad at `freq`. */
function response([b0, b1, b2, a1, a2]: Biquad, freq: number, sampleRate: number): Complex {
  const w = (2 * Math.PI * freq) / sampleRate;
  const c1 = Math.cos(w);
  const s1 = -Math.sin(w);
  const c2 = Math.cos(2 * w);
  const s2 = -Math.sin(2 * w);
  const num: Complex = [b0 + b1 * c1 + b2 * c2, b1 * s1 + b2 * s2];
  const den: Complex = [1 + a1 * c1 + a2 * c2, a1 * s1 + a2 * s2];
  const d = den[0] ** 2 + den[1] ** 2;
  return [(num[0] * den[0] + num[1] * den[1]) / d, (num[1] * den[0] - num[0] * den[1]) / d];
}

const chain = (sections: readonly Biquad[], freq: number, sampleRate: number): Complex =>
  sections.reduce<Complex>((h, s) => mul(h, response(s, freq, sampleRate)), [1, 0]);

/** The gain of a cascade of biquads at `freq`, in dB. */
export function gainDb(sections: readonly Biquad[], freq: number, sampleRate: number): number {
  const [re, im] = chain(sections, freq, sampleRate);
  return 10 * Math.log10(re * re + im * im);
}

/** `n` frequencies from 10 Hz to just under Nyquist, evenly spaced by ear (logarithmically). */
export function frequencyGrid(sampleRate: number, n = 256): number[] {
  const top = Math.min(22_000, sampleRate * 0.49);
  return Array.from({ length: n }, (_, i) => 10 * (top / 10) ** (i / (n - 1)));
}

/** The filters a curve is made of (flat bands make none). */
export function filtersOf(curve: EqCurve): Filter[] {
  if (curve.kind === 'parametric') return curve.filters.filter((f) => f.gain !== 0);
  return curve.bands.flatMap((gain, i) => (gain ? [{ type: 'PK' as const, fc: BAND_FREQS[i], gain, q: BAND_Q }] : []));
}

/** The loudest a cascade makes any frequency, in dB (0 when it only cuts). The filters' own frequencies are looked at too: a narrow peak can fall between grid points. */
export function peakDb(filters: readonly Filter[], sampleRate: number): number {
  if (!filters.length) return 0;
  const sections = filters.map((f) => biquad(f, sampleRate));
  const at = [...frequencyGrid(sampleRate), ...filters.map((f) => f.fc).filter((f) => f < sampleRate * 0.49)];
  return at.reduce((peak, f) => Math.max(peak, gainDb(sections, f, sampleRate)), 0);
}

/**
 * The preamp actually applied: the chosen one, lowered until the loudest boost stays at full scale or under, so the
 * equalizer can't push a tone past it. (A preamp above 0 never applies: that would boost past full scale.)
 */
export function headroomPreampDb(curve: EqCurve, sampleRate: number): number {
  const peak = peakDb(filtersOf(curve), sampleRate);
  return Math.min(curve.preamp, peak > 0 ? -peak : 0);
}

/** The curve as drawn: its gain at each grid frequency (preamp left out). */
export function curveResponse(curve: EqCurve, freqs: readonly number[], sampleRate = 48_000): number[] {
  const sections = filtersOf(curve).map((f) => biquad(f, sampleRate));
  return freqs.map((f) => gainDb(sections, f, sampleRate));
}

/** A parametric curve read at the ten band frequencies, for carrying on with the sliders from it. */
export function graphicFrom(curve: EqCurve): number[] {
  if (curve.kind === 'graphic') return [...curve.bands];
  return curveResponse(curve, BAND_FREQS).map((db) => Math.round(Math.min(12, Math.max(-12, db))));
}

// --- Spatial ---------------------------------------------------------------------------------

/**
 * Spatial sound for stereo, on any headphones. Only the difference between the channels (side) is changed, plus a
 * quiet, late copy of the sum added to one ear and taken from the other. So the mono sum of the output is exactly the
 * mono sum of the input. The low side is turned down (what crossfeed does: bass hard on one side reaches both ears,
 * as from speakers), the high side up (wider), and the late copy moves the middle a little out of the head.
 */
export type SpatialParams = {
  /** Applied to the side signal. */
  side: Filter[];
  ambience: { gain: number; delayMs: number; highPass: number; lowPass: number };
};

export function spatialParams(strength: Spatial): SpatialParams | null {
  if (strength === 'off') return null;
  const wide = strength === 'wide';
  return {
    side: [
      { type: 'LSC', fc: 600, gain: wide ? -4 : -2.5, q: SHELF_Q },
      { type: 'HSC', fc: 2800, gain: wide ? 5 : 2.5, q: SHELF_Q },
    ],
    ambience: { gain: wide ? 0.14 : 0.07, delayMs: wide ? 13 : 9, highPass: 300, lowPass: 5000 },
  };
}

/** Low- and high-pass of the same cookbook (Butterworth), as Web Audio's `lowpass` / `highpass` nodes make them. */
export function passFilter(type: 'low' | 'high', fc: number, sampleRate: number): Biquad {
  const w = (2 * Math.PI * Math.min(fc, sampleRate * 0.45)) / sampleRate;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * SHELF_Q);
  const a0 = 1 + alpha;
  const b = type === 'low' ? [(1 - cos) / 2, 1 - cos, (1 - cos) / 2] : [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2];
  return [b[0] / a0, b[1] / a0, b[2] / a0, (-2 * cos) / a0, (1 - alpha) / a0];
}

const spatialPeaks = new Map<string, number>();

/** The loudest either output channel can get from full-scale input, in dB (0 or more). */
export function spatialPeakDb(p: SpatialParams, sampleRate: number): number {
  // A few thousand points per rate, for two strengths: worked out once.
  const key = `${JSON.stringify(p)}@${sampleRate}`;
  let peak = spatialPeaks.get(key);
  if (peak === undefined) spatialPeaks.set(key, (peak = measureSpatialPeakDb(p, sampleRate)));
  return peak;
}

function measureSpatialPeakDb(p: SpatialParams, sampleRate: number): number {
  const side = p.side.map((f) => biquad(f, sampleRate));
  const amb = [passFilter('high', p.ambience.highPass, sampleRate), passFilter('low', p.ambience.lowPass, sampleRate)];
  const delay = Math.round((p.ambience.delayMs / 1000) * sampleRate);
  let peak = 1;
  // A fine grid: the late copy's comb has a ripple every 80-110 Hz.
  for (let f = 10; f < Math.min(22_000, sampleRate * 0.49); f += 5) {
    const h = chain(side, f, sampleRate);
    const w = (2 * Math.PI * f * delay) / sampleRate;
    const d = mul(chain(amb, f, sampleRate), [p.ambience.gain * Math.cos(w), -p.ambience.gain * Math.sin(w)]);
    // L' = L(1+d+h)/2 + R(1+d−h)/2 and R' = L(1−d−h)/2 + R(1−d+h)/2.
    const mag = (re: number, im: number) => Math.hypot(re, im) / 2;
    const left = mag(1 + d[0] + h[0], d[1] + h[1]) + mag(1 + d[0] - h[0], d[1] - h[1]);
    const right = mag(1 - d[0] - h[0], -d[1] - h[1]) + mag(1 - d[0] + h[0], -d[1] + h[1]);
    peak = Math.max(peak, left, right);
  }
  return 20 * Math.log10(peak);
}

// --- What a platform is given ----------------------------------------------------------------

/** The effects in force: null when nothing changes a sample, and then no processor or node may be in the way. */
export type Effects = { curve: EqCurve | null; spatial: SpatialParams | null };

export function effectsOf(s: SoundSettings): Effects | null {
  const curve = s.eqOn ? currentCurve(s) : null;
  const eq = curve && (filtersOf(curve).length > 0 || curve.preamp < 0) ? curve : null;
  const spatial = spatialParams(s.spatial);
  return eq || spatial ? { curve: eq, spatial } : null;
}

/** Coefficients for one sample rate, as SoundProcessor.kt reads them. */
export type DspSet = {
  /** Linear gain before the filters: preamp and headroom. */
  gain: number;
  /** Five numbers per biquad, applied to every channel. */
  eq: number[];
  /** Stereo only. `gain` is what the spatial stage needs taken off, also linear. */
  spatial: { side: number[]; ambience: number[]; ambienceGain: number; delay: number; gain: number } | null;
};

export type NativeDsp = { rates: number[]; sets: DspSet[] };

const linear = (db: number) => 10 ** (db / 20);

export function dspSet(fx: Effects, sampleRate: number): DspSet {
  const filters = fx.curve ? filtersOf(fx.curve) : [];
  const sp = fx.spatial;
  return {
    gain: fx.curve ? linear(headroomPreampDb(fx.curve, sampleRate)) : 1,
    eq: filters.flatMap((f) => biquad(f, sampleRate)),
    spatial: sp && {
      side: sp.side.flatMap((f) => biquad(f, sampleRate)),
      ambience: [...passFilter('high', sp.ambience.highPass, sampleRate), ...passFilter('low', sp.ambience.lowPass, sampleRate)],
      ambienceGain: sp.ambience.gain,
      delay: Math.round((sp.ambience.delayMs / 1000) * sampleRate),
      gain: linear(-spatialPeakDb(sp, sampleRate)),
    },
  };
}

export function nativeDsp(fx: Effects | null): NativeDsp | null {
  return fx ? { rates: SAMPLE_RATES, sets: SAMPLE_RATES.map((r) => dspSet(fx, r)) } : null;
}

// --- Reference processor ---------------------------------------------------------------------

/** A direct form 1 biquad with its history, as the Kotlin processor runs it. */
function filter(c: readonly number[], at: number) {
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  return (x: number): number => {
    const y = c[at] * x + c[at + 1] * x1 + c[at + 2] * x2 - c[at + 3] * y1 - c[at + 4] * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    return y;
  };
}

const cascade = (coeffs: readonly number[]) => {
  const all = Array.from({ length: coeffs.length / 5 }, (_, i) => filter(coeffs, i * 5));
  return (x: number) => all.reduce((v, f) => f(v), x);
};

/**
 * What the processors do with a stereo signal, in plain TS: the reference the tests check the design against (mono
 * sum, no clipping) and the one SoundProcessor.kt mirrors.
 */
export function processStereo(set: DspSet, left: ArrayLike<number>, right: ArrayLike<number>): { left: Float64Array; right: Float64Array } {
  const n = left.length;
  const out = { left: new Float64Array(n), right: new Float64Array(n) };
  const eqL = cascade(set.eq);
  const eqR = cascade(set.eq);
  const sp = set.spatial;
  const side = sp ? cascade(sp.side) : null;
  const amb = sp ? cascade(sp.ambience) : null;
  const ring = new Float64Array(sp ? Math.max(1, sp.delay) : 1);
  let pos = 0;
  for (let i = 0; i < n; i++) {
    let l = eqL(left[i] * set.gain);
    let r = eqR(right[i] * set.gain);
    if (sp && side && amb) {
      const m = ((l + r) / 2) * sp.gain;
      const s = ((l - r) / 2) * sp.gain;
      const late = sp.delay > 0 ? ring[pos] : m;
      ring[pos] = m;
      pos = (pos + 1) % ring.length;
      const wide = side(s) + amb(late) * sp.ambienceGain;
      l = m + wide;
      r = m - wide;
    }
    out.left[i] = l;
    out.right[i] = r;
  }
  return out;
}
