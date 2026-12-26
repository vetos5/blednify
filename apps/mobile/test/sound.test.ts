// Settings → Sound: the saved value, the curve in force, speed and pitch, which songs crossfade, what a platform
// offers (core/sound-pure.ts) and the AutoEq import (core/sound-autoeq-pure.ts).
import { describe, expect, test } from 'bun:test';

import { parseParametricEq } from '../src/core/sound-autoeq-pure';
import {
  continuesAlbum,
  currentCurve,
  DEFAULT_SOUND,
  EQ_PRESETS,
  freeEqName,
  parseSound,
  planCrossfade,
  playbackParams,
  soundSummary,
  soundSupport,
  type MixSong,
} from '../src/core/sound-pure';
import { soundConfig } from '../src/core/player/sound-config';

describe('the saved settings', () => {
  test('nothing saved, or something unreadable, is everything off', () => {
    for (const raw of [undefined, null, '', 'nope', '[1]', '{"speed":"fast","spatial":"huge","eqId":"gone"}']) {
      expect(parseSound(raw)).toEqual(DEFAULT_SOUND);
    }
    expect(DEFAULT_SOUND).toMatchObject({ eqOn: false, spatial: 'off', speed: 1, pitch: 0, skipSilence: false, crossfadeSec: 0, albumGapless: true });
  });

  test('values are clamped to what the player does', () => {
    const s = parseSound(JSON.stringify({ speed: 9, pitch: -20, crossfadeSec: 40, manual: { kind: 'graphic', preamp: -99, bands: [99, 'x'] } }));
    expect([s.speed, s.pitch, s.crossfadeSec]).toEqual([2, -6, 12]);
    expect(s.manual).toEqual({ kind: 'graphic', preamp: -12, bands: [12, 0, 0, 0, 0, 0, 0, 0, 0, 0] });
  });

  test('saved curves survive, broken ones and ones posing as presets are dropped', () => {
    const curve = { kind: 'parametric', preamp: -5, filters: [{ type: 'PK', fc: 1000, gain: 3, q: 1 }] };
    const s = parseSound(
      JSON.stringify({ eqId: 'eq-1', saved: [{ id: 'eq-1', name: ' My   cans ', curve }, { id: 'flat', name: 'x', curve }, { id: 'eq-2', name: 'bad', curve: {} }] }),
    );
    expect(s.saved.map((e) => [e.id, e.name])).toEqual([['eq-1', 'My cans']]);
    expect(currentCurve(s)).toEqual(curve as never);
  });

  test('there are about a dozen presets, with different ids, all within the sliders', () => {
    expect(EQ_PRESETS.length).toBeGreaterThanOrEqual(12);
    expect(new Set(EQ_PRESETS.map((p) => p.id)).size).toBe(EQ_PRESETS.length);
    for (const p of EQ_PRESETS) {
      const c = p.curve;
      expect(c.kind).toBe('graphic');
      if (c.kind === 'graphic') {
        expect(c.bands).toHaveLength(10);
        expect(c.bands.every((g) => Math.abs(g) <= 12)).toBe(true);
      }
    }
  });

  test('a name already taken gets a number', () => {
    expect(freeEqName('Rock', [])).toBe('Rock 2');
    expect(freeEqName('  ', [])).toBe('My equalizer');
  });
});

describe('speed and pitch', () => {
  test('keep pitch leaves the pitch alone; without it the pitch follows the speed', () => {
    expect(playbackParams({ speed: 1.5, pitch: 0, keepPitch: true })).toEqual({ speed: 1.5, pitch: 1 });
    expect(playbackParams({ speed: 1.5, pitch: 0, keepPitch: false })).toEqual({ speed: 1.5, pitch: 1.5 });
  });
  test('semitones are frequency ratios, on top of either', () => {
    expect(playbackParams({ speed: 1, pitch: 6, keepPitch: true }).pitch).toBeCloseTo(Math.SQRT2, 3);
    expect(playbackParams({ speed: 2, pitch: -6, keepPitch: false }).pitch).toBeCloseTo(2 / Math.SQRT2, 3);
  });
  test('defaults are exactly the plain player', () => {
    expect(soundConfig(DEFAULT_SOUND, 'android')).toMatchObject({ speed: 1, pitch: 1, skipSilence: false, dsp: null, effects: null });
  });
  test('the equalizer on but flat adds no processing', () => {
    expect(soundConfig({ ...DEFAULT_SOUND, eqOn: true }, 'android').dsp).toBeNull();
    expect(soundConfig({ ...DEFAULT_SOUND, eqId: 'rock' }, 'android').dsp).toBeNull(); // picked but off
    expect(soundConfig({ ...DEFAULT_SOUND, eqOn: true, eqId: 'rock' }, 'android').dsp).not.toBeNull();
    expect(soundConfig({ ...DEFAULT_SOUND, spatial: 'light' }, 'web').effects).not.toBeNull();
  });
});

describe('which songs crossfade', () => {
  const song = (over: Partial<MixSong> = {}): MixSong => ({ key: 'a', album: 'Album', albumId: 'al', artist: 'Artist', durationMs: 200_000, trackNumber: 1, discNumber: null, ...over });
  const other = song({ key: 'b', album: 'Other', albumId: 'other' });
  const opts = { seconds: 6, albumGapless: true, repeatOne: false, outSeekable: true };

  test('two unrelated songs mix for the chosen time', () => {
    expect(planCrossfade(song(), other, opts)).toBe(6000);
  });
  test('never: off, no next song, repeat one, the same song, an unseekable stream, an unknown length', () => {
    expect(planCrossfade(song(), other, { ...opts, seconds: 0 })).toBe(0);
    expect(planCrossfade(song(), undefined, opts)).toBe(0);
    expect(planCrossfade(song(), other, { ...opts, repeatOne: true })).toBe(0);
    expect(planCrossfade(song(), song(), opts)).toBe(0);
    expect(planCrossfade(song(), other, { ...opts, outSeekable: false })).toBe(0);
    expect(planCrossfade(song({ durationMs: 0 }), other, opts)).toBe(0);
  });
  test('short songs give at most a third of themselves; too short to mix is gapless', () => {
    expect(planCrossfade(song({ durationMs: 9_000 }), other, opts)).toBe(3000);
    expect(planCrossfade(song(), { ...other, durationMs: 12_000 }, { ...opts, seconds: 12 })).toBe(4000);
    expect(planCrossfade(song({ durationMs: 2_000 }), other, opts)).toBe(0);
  });
  test('consecutive songs of an album are left gapless; skipped, reordered or other-album ones mix', () => {
    const next = song({ key: 'b', trackNumber: 2 });
    expect(continuesAlbum(song(), next)).toBe(true);
    expect(planCrossfade(song(), next, opts)).toBe(0);
    expect(planCrossfade(song(), next, { ...opts, albumGapless: false })).toBe(6000);
    expect(planCrossfade(song(), song({ key: 'b', trackNumber: 3 }), opts)).toBe(6000);
    expect(planCrossfade(next, song(), opts)).toBe(6000);
  });
  test('the next disc carries on, and without track numbers an album is left alone', () => {
    expect(continuesAlbum(song({ trackNumber: 12, discNumber: 1 }), song({ key: 'b', trackNumber: 1, discNumber: 2 }))).toBe(true);
    expect(continuesAlbum(song({ trackNumber: null }), song({ key: 'b', trackNumber: null }))).toBe(true);
    // Albums without an id are told apart by name and artist.
    expect(continuesAlbum(song({ albumId: '' }), song({ key: 'b', albumId: '', trackNumber: 2 }))).toBe(true);
    expect(continuesAlbum(song({ albumId: '' }), song({ key: 'b', albumId: '', artist: 'Else', trackNumber: 2 }))).toBe(false);
    expect(continuesAlbum(song({ album: '' }), song({ key: 'b', album: '', trackNumber: 2 }))).toBe(false);
  });
});

describe('what a platform offers', () => {
  test('Android has all of it, iOS none, the web what Web Audio and its own server allow', () => {
    expect(Object.values(soundSupport({ os: 'android', webAudio: false, sameOriginServer: false })).every((v) => v === null)).toBe(true);
    expect(Object.values(soundSupport({ os: 'ios', webAudio: true, sameOriginServer: true })).every((v) => v !== null)).toBe(true);
    const web = soundSupport({ os: 'web', webAudio: true, sameOriginServer: true });
    expect([web.eq, web.spatial, web.speed]).toEqual([null, null, null]);
    expect(web.androidOnly).not.toBeNull();
    const foreign = soundSupport({ os: 'web', webAudio: true, sameOriginServer: false });
    expect(foreign.eq).not.toBeNull();
    expect(foreign.speed).toBeNull();
  });
  test('the menu line names what is on', () => {
    const all = soundSupport({ os: 'android', webAudio: false, sameOriginServer: false });
    expect(soundSummary(DEFAULT_SOUND, all)).toBe('Equalizer, spatial, speed');
    expect(soundSummary({ ...DEFAULT_SOUND, eqOn: true, eqId: 'rock', spatial: 'wide', speed: 1.25, crossfadeSec: 4 }, all)).toBe(
      'Rock EQ · Wide spatial · 1.25× · 4 s crossfade',
    );
    // What this platform can't do isn't listed.
    expect(soundSummary({ ...DEFAULT_SOUND, crossfadeSec: 4 }, soundSupport({ os: 'web', webAudio: true, sameOriginServer: true }))).toBe('Equalizer, spatial, speed');
  });
});

describe('AutoEq import', () => {
  const text = `Preamp: -6.8 dB
Filter 1: ON LSC Fc 105 Hz Gain 6.5 dB Q 0.70
Filter 2: ON PK Fc 2000 Hz Gain -2.3 dB Q 1.41
Filter 3: ON HSC Fc 10000 Hz Gain -1.0 dB Q 0.70
Filter 4: OFF PK Fc 100 Hz Gain 3 dB Q 1
`;
  test('preamp and filters, skipping the ones switched off', () => {
    expect(parseParametricEq(text)).toEqual({
      skipped: 0,
      curve: {
        kind: 'parametric',
        preamp: -6.8,
        filters: [
          { type: 'LSC', fc: 105, gain: 6.5, q: 0.7 },
          { type: 'PK', fc: 2000, gain: -2.3, q: 1.41 },
          { type: 'HSC', fc: 10000, gain: -1, q: 0.7 },
        ],
      },
    });
  });
  test('Windows line ends, unnumbered filters, a decimal comma and a shelf without Q', () => {
    const r = parseParametricEq('Filter: ON LS Fc 80 Hz Gain 4,5 dB\r\nFilter: ON PEQ Fc 500 Hz Gain -3 dB Q 2\r\n')!;
    expect(r.curve.preamp).toBe(0);
    expect(r.curve.filters).toEqual([
      { type: 'LSC', fc: 80, gain: 4.5, q: Math.SQRT1_2 },
      { type: 'PK', fc: 500, gain: -3, q: 2 },
    ]);
  });
  test('filters the player does not run are counted, not applied', () => {
    const r = parseParametricEq(`${text}Filter 5: ON HP Fc 20 Hz\nFilter 6: ON PK Fc 100 Hz Gain 1 dB`)!;
    expect(r.skipped).toBe(2); // a high-pass, and a peaking filter without Q
    expect(r.curve.filters).toHaveLength(3);
  });
  test('text without any filter is refused', () => {
    for (const bad of ['', 'Preamp: -3 dB', 'GraphicEQ: 20 0; 30 1', 'hello']) expect(parseParametricEq(bad)).toBeNull();
  });
});
