
import { msg, t } from '@/i18n';/**
 * Sound settings (Settings → Sound): what they are, their limits and presets, and the rules that need no device: which
 * curve is in force, what playback parameters speed and pitch make, and whether two songs crossfade. Pure (no React or
 * native imports), unit-tested in test/sound.test.ts. The filter math is in sound-dsp-pure.ts, the store in sound.ts.
 */

/** The ten graphic bands, in Hz (ISO octave centres). */
export const BAND_FREQS = [31.25, 62.5, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;
export const BAND_LABELS = ['31', '62', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'] as const;
export const BAND_COUNT = BAND_FREQS.length;
/** Band and preamp sliders, ± dB. */
export const MAX_GAIN_DB = 12;
export const MAX_FILTERS = 32;
export const MAX_SAVED_EQS = 30;
export const MIN_SPEED = 0.5;
export const MAX_SPEED = 2;
export const SPEED_STEP = 0.05;
export const MAX_PITCH_ST = 6;
export const MAX_CROSSFADE_S = 12;

/** One filter of a parametric curve: peaking, low shelf or high shelf (Equalizer APO's PK / LSC / HSC). */
export type Filter = { type: 'PK' | 'LSC' | 'HSC'; fc: number; gain: number; q: number };

export type EqCurve =
  | { kind: 'graphic'; preamp: number; bands: number[] }
  | { kind: 'parametric'; preamp: number; filters: Filter[] };

export type SavedEq = { id: string; name: string; curve: EqCurve };

export type Spatial = 'off' | 'light' | 'wide';
export const SPATIAL_OPTIONS = [
  { value: 'off', label: msg('Off') },
  { value: 'light', label: msg('Light') },
  { value: 'wide', label: msg('Wide') },
] as const satisfies readonly { value: Spatial; label: string }[];

export type SoundSettings = {
  eqOn: boolean;
  /** A preset id, a saved curve's id, or `MANUAL_EQ` (the sliders as they were left). */
  eqId: string;
  /** The curve the sliders were last dragged into. */
  manual: EqCurve;
  saved: SavedEq[];
  spatial: Spatial;
  speed: number;
  /** Semitones. */
  pitch: number;
  /** A speed change keeps the pitch; off, the pitch follows the speed like a tape. */
  keepPitch: boolean;
  skipSilence: boolean;
  /** 0 = off. */
  crossfadeSec: number;
  /** Songs of one album played in album order are never mixed. */
  albumGapless: boolean;
};

export const MANUAL_EQ = 'manual';

const flatBands = (): number[] => new Array(BAND_COUNT).fill(0);

export const DEFAULT_SOUND: SoundSettings = {
  eqOn: false,
  eqId: 'flat',
  manual: { kind: 'graphic', preamp: 0, bands: flatBands() },
  saved: [],
  spatial: 'off',
  speed: 1,
  pitch: 0,
  keepPitch: true,
  skipSilence: false,
  crossfadeSec: 0,
  albumGapless: true,
};

const preset = (id: string, name: string, bands: number[]): SavedEq => ({ id, name, curve: { kind: 'graphic', preamp: 0, bands } });

/** Built-in curves. The preamp is 0: headroom is taken automatically (sound-dsp-pure.ts). Bands: 31 Hz … 16 kHz. */
export const EQ_PRESETS: readonly SavedEq[] = [
  preset('flat', msg('Flat'), flatBands()),
  preset('bass-boost', msg('Bass boost'), [6, 5, 4, 2, 0, 0, 0, 0, 0, 0]),
  preset('treble-boost', msg('Treble boost'), [0, 0, 0, 0, 0, 1, 2, 4, 5, 6]),
  preset('vocal', msg('Vocal'), [-2, -2, -1, 1, 3, 4, 3, 2, 0, -1]),
  preset('rock', msg('Rock'), [4, 3, 2, 0, -1, -1, 1, 2, 3, 4]),
  preset('pop', msg('Pop'), [-1, 0, 1, 3, 4, 3, 1, 0, -1, -1]),
  preset('electronic', msg('Electronic'), [5, 4, 1, 0, -2, 1, 0, 1, 4, 5]),
  preset('hip-hop', msg('Hip-hop'), [5, 5, 2, 3, -1, -1, 1, -1, 2, 3]),
  preset('jazz', msg('Jazz'), [3, 2, 1, 2, -2, -2, 0, 1, 2, 3]),
  preset('classical', msg('Classical'), [4, 3, 2, 1, -1, -1, 0, 2, 3, 3]),
  preset('acoustic', msg('Acoustic'), [4, 4, 3, 1, 1, 1, 3, 3, 3, 2]),
  preset('loudness', msg('Loudness'), [6, 4, 0, -1, -2, -1, 0, 1, 4, 5]),
  preset('small-speakers', msg('Small speakers'), [-6, -3, 2, 3, 2, 1, 1, 2, 2, 1]),
];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
/** One decimal is what a slider or a file needs, and keeps the saved JSON free of 0.30000000000000004. */
const tenth = (v: number) => Math.round(v * 10) / 10;

export const clampGain = (db: number): number => tenth(clamp(num(db, 0), -MAX_GAIN_DB, MAX_GAIN_DB));
export const clampSpeed = (v: number): number => Math.round(clamp(num(v, 1), MIN_SPEED, MAX_SPEED) * 100) / 100;
export const clampPitch = (v: number): number => Math.round(clamp(num(v, 0), -MAX_PITCH_ST, MAX_PITCH_ST));
export const clampCrossfade = (v: number): number => Math.round(clamp(num(v, 0), 0, MAX_CROSSFADE_S));

/** A filter within what the player can run; null for one that can't be read. Imported gains go further than the sliders. */
export function cleanFilter(f: unknown): Filter | null {
  if (!f || typeof f !== 'object') return null;
  const { type, fc, gain, q } = f as Record<string, unknown>;
  if (type !== 'PK' && type !== 'LSC' && type !== 'HSC') return null;
  if (typeof fc !== 'number' || typeof gain !== 'number' || typeof q !== 'number') return null;
  if (!Number.isFinite(fc) || !Number.isFinite(gain) || !Number.isFinite(q) || fc <= 0 || q <= 0) return null;
  return { type, fc: clamp(fc, 10, 24_000), gain: clamp(gain, -30, 30), q: clamp(q, 0.1, 20) };
}

/** An imported preamp can be far below the slider's range (AutoEq: -6 to -12 dB, some measurements lower). */
export const clampImportedPreamp = (v: number): number => tenth(clamp(num(v, 0), -30, MAX_GAIN_DB));

export function cleanCurve(c: unknown): EqCurve | null {
  if (!c || typeof c !== 'object') return null;
  const v = c as Record<string, unknown>;
  if (v.kind === 'graphic' && Array.isArray(v.bands)) {
    const bands = v.bands as unknown[];
    return { kind: 'graphic', preamp: clampGain(v.preamp as number), bands: flatBands().map((_, i) => clampGain(bands[i] as number)) };
  }
  if (v.kind === 'parametric' && Array.isArray(v.filters)) {
    const filters = v.filters.map(cleanFilter).filter((f): f is Filter => !!f).slice(0, MAX_FILTERS);
    return filters.length ? { kind: 'parametric', preamp: clampImportedPreamp(v.preamp as number), filters } : null;
  }
  return null;
}

export const cleanEqName = (name: string): string => name.trim().replace(/\s+/g, ' ').slice(0, 40);

/** The saved JSON; anything missing or unreadable is its default, so an old or damaged value never breaks playback. */
export function parseSound(raw: string | null | undefined): SoundSettings {
  let v: Record<string, unknown> = {};
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object') v = parsed as Record<string, unknown>;
  } catch {
    // Corrupt: the defaults.
  }
  const saved: SavedEq[] = [];
  for (const s of Array.isArray(v.saved) ? (v.saved as unknown[]) : []) {
    if (!s || typeof s !== 'object') continue;
    const { id, name, curve } = s as Record<string, unknown>;
    const clean = cleanCurve(curve);
    if (typeof id !== 'string' || !id || typeof name !== 'string' || !clean) continue;
    if (isPresetId(id) || id === MANUAL_EQ || saved.some((o) => o.id === id)) continue;
    saved.push({ id, name: cleanEqName(name) || t('My equalizer'), curve: clean });
  }
  const eqId = typeof v.eqId === 'string' && (v.eqId === MANUAL_EQ || isPresetId(v.eqId) || saved.some((s) => s.id === v.eqId)) ? v.eqId : 'flat';
  return {
    eqOn: v.eqOn === true,
    eqId,
    manual: cleanCurve(v.manual) ?? DEFAULT_SOUND.manual,
    saved: saved.slice(0, MAX_SAVED_EQS),
    spatial: v.spatial === 'light' || v.spatial === 'wide' ? v.spatial : 'off',
    speed: clampSpeed(v.speed as number),
    pitch: clampPitch(v.pitch as number),
    keepPitch: v.keepPitch !== false,
    skipSilence: v.skipSilence === true,
    crossfadeSec: clampCrossfade(v.crossfadeSec as number),
    albumGapless: v.albumGapless !== false,
  };
}

export function isPresetId(id: string): boolean {
  return EQ_PRESETS.some((p) => p.id === id);
}

/** The curve `eqId` names, whether the equalizer is on or not. */
export function currentCurve(s: Pick<SoundSettings, 'eqId' | 'manual' | 'saved'>): EqCurve {
  if (s.eqId === MANUAL_EQ) return s.manual;
  return (EQ_PRESETS.find((p) => p.id === s.eqId) ?? s.saved.find((p) => p.id === s.eqId))?.curve ?? EQ_PRESETS[0].curve;
}

export function eqName(s: Pick<SoundSettings, 'eqId' | 'saved'>): string {
  return (EQ_PRESETS.find((p) => p.id === s.eqId) ?? s.saved.find((p) => p.id === s.eqId))?.name ?? msg('Custom');
}

/** The first of "Name", "Name 2", "Name 3"… no saved curve has. */
export function freeEqName(wanted: string, saved: readonly SavedEq[]): string {
  const base = cleanEqName(wanted) || t('My equalizer');
  const taken = new Set([...EQ_PRESETS, ...saved].map((s) => s.name.toLowerCase()));
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} ${n}`;
  return name;
}

// --- Speed and pitch -------------------------------------------------------------------------

/**
 * What the player is given (Media3 `PlaybackParameters(speed, pitch)`): the pitch is a frequency ratio. With "keep
 * pitch" off it follows the speed (a tape run faster); the semitones come on top of either.
 */
export function playbackParams(s: Pick<SoundSettings, 'speed' | 'pitch' | 'keepPitch'>): { speed: number; pitch: number } {
  const speed = clampSpeed(s.speed);
  const ratio = (s.keepPitch ? 1 : speed) * 2 ** (clampPitch(s.pitch) / 12);
  return { speed, pitch: Math.round(ratio * 10_000) / 10_000 };
}

export const formatSpeed = (speed: number): string => `${+speed.toFixed(2)}×`;
export const formatPitch = (st: number): string => (st === 0 ? '0' : `${st > 0 ? '+' : '−'}${Math.abs(st)}`);
export const formatDb = (db: number): string => (t('{n} dB', { n: db === 0 ? '0' : `${db > 0 ? '+' : '−'}${+Math.abs(db).toFixed(1)}` }));

// --- Crossfade -------------------------------------------------------------------------------

/** The facts about a song the crossfade rules read. */
export type MixSong = {
  key: string;
  album: string;
  albumId: string;
  artist: string;
  durationMs: number;
  trackNumber: number | null;
  discNumber: number | null;
};

/** A mix shorter than this is only a glitch: the songs follow each other gaplessly instead. */
const MIN_CROSSFADE_MS = 1_000;
/** A song gives at most this share of itself to a mix, so a short interlude is still heard. */
const MAX_SHARE = 1 / 3;

const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * `next` carries on the album `cur` is from: the next track of the same disc, or the first of the next one. Without
 * track numbers there is no telling, and two songs of one album are left as the album has them.
 */
export function continuesAlbum(cur: MixSong, next: MixSong): boolean {
  if (!cur.album.trim()) return false;
  const sameAlbum =
    (!!cur.albumId && cur.albumId === next.albumId) || (sameText(cur.album, next.album) && sameText(cur.artist, next.artist));
  if (!sameAlbum) return false;
  if (cur.trackNumber === null || next.trackNumber === null) return true;
  const disc = cur.discNumber ?? 1;
  const nextDisc = next.discNumber ?? 1;
  if (nextDisc === disc) return next.trackNumber === cur.trackNumber + 1;
  return nextDisc === disc + 1 && next.trackNumber === 1;
}

/**
 * How long `cur` and the song after it overlap, in ms of `cur` (0 = no mix, the gapless transition). `outSeekable`: the
 * end of `cur`'s stream can be opened a second time (not a converted stream the server can't start part-way).
 */
export function planCrossfade(
  cur: MixSong,
  next: MixSong | undefined,
  opts: { seconds: number; albumGapless: boolean; repeatOne: boolean; outSeekable: boolean },
): number {
  const wanted = clampCrossfade(opts.seconds) * 1000;
  if (!wanted || !next || opts.repeatOne || !opts.outSeekable || next.key === cur.key) return 0;
  if (!(cur.durationMs > 0) || !(next.durationMs > 0)) return 0;
  if (opts.albumGapless && continuesAlbum(cur, next)) return 0;
  const ms = Math.floor(Math.min(wanted, cur.durationMs * MAX_SHARE, next.durationMs * MAX_SHARE));
  return ms >= MIN_CROSSFADE_MS ? ms : 0;
}

// --- What this platform can do ---------------------------------------------------------------

export type SoundSupport = {
  /** null = available, else one line saying why not. */
  eq: string | null;
  spatial: string | null;
  speed: string | null;
  /** Pitch in semitones, silence skipping and crossfade: the Android player's. */
  androidOnly: string | null;
};

export function soundSupport(env: { os: string; webAudio: boolean; sameOriginServer: boolean }): SoundSupport {
  if (env.os === 'android') return { eq: null, spatial: null, speed: null, androidOnly: null };
  if (env.os !== 'web') {
    const no = msg('Not available in this app yet.');
    return { eq: no, spatial: no, speed: no, androidOnly: no };
  }
  // The Web Audio graph only takes songs from the page's own address (core/player/gain-graph.web.ts).
  const graph = !env.webAudio
    ? msg('This browser has no Web Audio.')
    : env.sameOriginServer
      ? null
      : msg('Only for songs from the server this web app is served from.');
  return { eq: graph, spatial: graph, speed: null, androidOnly: msg('Only in the Android app.') };
}

/** The Settings menu's line for the Sound page: what is on, or what is there. */
export function soundSummary(s: SoundSettings, support: SoundSupport): string {
  const on: string[] = [];
  if (s.eqOn && !support.eq) on.push(t('{name} EQ', { name: isPresetId(s.eqId) || s.eqId === MANUAL_EQ ? t(eqName(s)) : eqName(s) }));
  if (s.spatial !== 'off' && !support.spatial) on.push(s.spatial === 'wide' ? t('Wide spatial') : t('Light spatial'));
  if (s.speed !== 1 && !support.speed) on.push(formatSpeed(s.speed));
  if (s.pitch !== 0 && !support.androidOnly) on.push(t('pitch {pitch}', { pitch: formatPitch(s.pitch) }));
  if (s.crossfadeSec && !support.androidOnly) on.push(t('{n} s crossfade', { n: s.crossfadeSec }));
  if (s.skipSilence && !support.androidOnly) on.push(t('skips silence'));
  return on.length ? on.join(' · ') : t('Equalizer, spatial, speed');
}
