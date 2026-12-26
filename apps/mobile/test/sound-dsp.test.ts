// The filter math both platforms run (core/sound-dsp-pure.ts): filter responses, the automatic headroom, and the
// promises of the spatial stage (mono sum unchanged, nothing past full scale).
import { describe, expect, test } from 'bun:test';

import {
  biquad,
  dspSet,
  effectsOf,
  filtersOf,
  frequencyGrid,
  gainDb,
  graphicFrom,
  headroomPreampDb,
  IDENTITY,
  nativeDsp,
  passFilter,
  peakDb,
  processStereo,
  SAMPLE_RATES,
  SHELF_Q,
  spatialParams,
} from '../src/core/sound-dsp-pure';
import { BAND_FREQS, DEFAULT_SOUND, EQ_PRESETS, type EqCurve } from '../src/core/sound-pure';

const RATE = 48_000;
const graphic = (bands: number[], preamp = 0): EqCurve => ({ kind: 'graphic', preamp, bands });
const flat = new Array(10).fill(0);

describe('biquads', () => {
  test('a peaking filter has its gain at its frequency and none far away', () => {
    const f = [biquad({ type: 'PK', fc: 1000, gain: 6, q: 1.41 }, RATE)];
    expect(gainDb(f, 1000, RATE)).toBeCloseTo(6, 3);
    expect(gainDb(f, 20, RATE)).toBeCloseTo(0, 1);
    expect(gainDb(f, 20_000, RATE)).toBeCloseTo(0, 1);
  });
  test('shelves reach their gain on their side and half of it at the corner', () => {
    const low = [biquad({ type: 'LSC', fc: 200, gain: -8, q: SHELF_Q }, RATE)];
    expect(gainDb(low, 10, RATE)).toBeCloseTo(-8, 1);
    expect(gainDb(low, 200, RATE)).toBeCloseTo(-4, 1);
    expect(gainDb(low, 10_000, RATE)).toBeCloseTo(0, 1);
    const high = [biquad({ type: 'HSC', fc: 4000, gain: 5, q: SHELF_Q }, RATE)];
    expect(gainDb(high, 20_000, RATE)).toBeCloseTo(5, 1);
    expect(gainDb(high, 4000, RATE)).toBeCloseTo(2.5, 1);
    expect(gainDb(high, 100, RATE)).toBeCloseTo(0, 1);
  });
  test('the pass filters are 3 dB down at their corner', () => {
    expect(gainDb([passFilter('low', 5000, RATE)], 5000, RATE)).toBeCloseTo(-3, 1);
    expect(gainDb([passFilter('high', 300, RATE)], 300, RATE)).toBeCloseTo(-3, 1);
  });
  test('no gain, or a band above Nyquist, is no filter', () => {
    expect(biquad({ type: 'PK', fc: 1000, gain: 0, q: 1 }, RATE)).toEqual(IDENTITY);
    expect(biquad({ type: 'PK', fc: 16_000, gain: 6, q: 1 }, 22_050)).toEqual(IDENTITY);
  });
  test('every filter at every sample rate is stable', () => {
    for (const rate of SAMPLE_RATES)
      for (const type of ['PK', 'LSC', 'HSC'] as const)
        for (const fc of [10, ...BAND_FREQS, 20_000])
          for (const gain of [-30, 30])
            for (const q of [0.1, 20]) {
              const [, , , a1, a2] = biquad({ type, fc, gain, q }, rate);
              // Both poles inside the unit circle.
              expect(Math.abs(a2)).toBeLessThan(1);
              expect(Math.abs(a1)).toBeLessThan(1 + a2);
            }
  });
});

describe('headroom', () => {
  test('a boost is paid for in preamp, so no frequency comes out past full scale', () => {
    for (const p of EQ_PRESETS) {
      const pre = headroomPreampDb(p.curve, RATE);
      const sections = filtersOf(p.curve).map((f) => biquad(f, RATE));
      for (const f of frequencyGrid(RATE, 1000)) expect(gainDb(sections, f, RATE) + pre).toBeLessThanOrEqual(0.05);
    }
  });
  test('only what is needed: a curve that only cuts keeps its level, and a lower preamp is kept', () => {
    expect(headroomPreampDb(graphic([-6, -3, 0, 0, 0, 0, 0, 0, 0, 0]), RATE)).toBe(0);
    expect(headroomPreampDb(graphic(flat, 6), RATE)).toBe(0);
    expect(headroomPreampDb(graphic([6, 0, 0, 0, 0, 0, 0, 0, 0, 0], -10), RATE)).toBe(-10);
    expect(headroomPreampDb(graphic([0, 0, 0, 0, 0, 6, 0, 0, 0, 0]), RATE)).toBeCloseTo(-6, 1);
  });
  test('neighbouring boosts add up, and so does their headroom', () => {
    const c = graphic([0, 0, 0, 0, 12, 12, 0, 0, 0, 0]);
    expect(peakDb(filtersOf(c), RATE)).toBeGreaterThan(13);
    expect(headroomPreampDb(c, RATE)).toBeLessThan(-13);
  });
  test('a narrow imported peak between grid points is still found', () => {
    expect(peakDb([{ type: 'PK', fc: 3333, gain: 10, q: 20 }], RATE)).toBeCloseTo(10, 2);
  });
  test('a parametric curve reads back as sliders', () => {
    const c: EqCurve = { kind: 'parametric', preamp: -6, filters: [{ type: 'PK', fc: 1000, gain: 6, q: 1.41 }] };
    const bands = graphicFrom(c);
    expect(bands[5]).toBe(6);
    expect(bands[0]).toBe(0);
  });
});

/** A second of deterministic noise, hard-limited to full scale. */
function noise(seed: number, n: number): Float64Array {
  let s = seed;
  return Float64Array.from({ length: n }, () => {
    s = (s * 48271) % 2147483647;
    return (s / 2147483647) * 2 - 1;
  });
}
const sine = (f: number, n: number, amp = 1) => Float64Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * f * i) / RATE));
/** Peak after the filters have settled. */
const peak = (a: Float64Array) => a.subarray(RATE / 4).reduce((m, v) => Math.max(m, Math.abs(v)), 0);

describe('spatial sound', () => {
  const sets = (['light', 'wide'] as const).map((s) => [s, dspSet({ curve: null, spatial: spatialParams(s) }, RATE)] as const);
  const left = noise(1, RATE);
  const right = noise(2, RATE);

  test.each(sets)('%s: the mono sum is the input\'s mono sum, only quieter by the headroom', (_, set) => {
    const out = processStereo(set, left, right);
    for (let i = 0; i < RATE; i += 37) expect((out.left[i] + out.right[i]) / 2).toBeCloseTo(((left[i] + right[i]) / 2) * set.spatial!.gain, 9);
  });

  test.each(sets)('%s: full-scale tones stay at full scale or under, however they sit between the channels', (_, set) => {
    for (const f of [40, 200, 600, 1000, 2800, 5000, 10_000]) {
      const s = sine(f, RATE);
      for (const [l, r] of [
        [s, s],
        [s, new Float64Array(RATE)],
        [s, s.map((v) => -v)],
      ]) {
        const out = processStereo(set, l, r);
        expect(Math.max(peak(out.left), peak(out.right))).toBeLessThanOrEqual(1.001);
      }
    }
  });

  test.each(sets)('%s: what differs between the ears gets wider up high and narrower down low', (_, set) => {
    const width = (f: number) => {
      const out = processStereo(set, sine(f, RATE, 0.5), sine(f, RATE, -0.5));
      return peak(out.left) / (0.5 * set.spatial!.gain);
    };
    expect(width(80)).toBeLessThan(0.95);
    expect(width(10_000)).toBeGreaterThan(1.1);
  });

  test('wide does more than light', () => {
    const [light, wide] = sets.map(([, s]) => processStereo(s, sine(10_000, RATE, 0.5), sine(10_000, RATE, -0.5)));
    expect(peak(wide.left) / sets[1][1].spatial!.gain).toBeGreaterThan(peak(light.left) / sets[0][1].spatial!.gain);
  });

  test('off is nothing at all', () => {
    expect(spatialParams('off')).toBeNull();
    expect(effectsOf(DEFAULT_SOUND)).toBeNull();
    expect(nativeDsp(null)).toBeNull();
  });
});

describe('what Android is sent', () => {
  test('a set of coefficients per sample rate, five numbers per filter', () => {
    const dsp = nativeDsp(effectsOf({ ...DEFAULT_SOUND, eqOn: true, eqId: 'rock', spatial: 'wide' }))!;
    expect(dsp.sets).toHaveLength(dsp.rates.length);
    const at = dsp.sets[dsp.rates.indexOf(48_000)];
    // Rock: nine of its bands are off zero.
    expect(at.eq).toHaveLength(9 * 5);
    expect(at.spatial!.side).toHaveLength(10);
    expect(at.spatial!.ambience).toHaveLength(10);
    expect(at.spatial!.delay).toBe(624); // 13 ms
    expect(at.gain).toBeLessThan(1);
    expect(JSON.stringify(dsp).length).toBeLessThan(30_000);
  });
});
