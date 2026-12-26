/**
 * Reads the "ParametricEQ" text that AutoEq writes for a headphone and Equalizer APO understands:
 *
 *     Preamp: -6.8 dB
 *     Filter 1: ON LSC Fc 105 Hz Gain 6.5 dB Q 0.70
 *     Filter 2: ON PK Fc 2000 Hz Gain -2.3 dB Q 1.41
 *
 * Pure, unit-tested in test/sound.test.ts.
 */
import { clampImportedPreamp, cleanFilter, MAX_FILTERS, type EqCurve, type Filter } from './sound-pure';

export type ParsedEq = {
  curve: Extract<EqCurve, { kind: 'parametric' }>;
  /** Filter lines that are on but of a kind the player doesn't run (low-pass, notch, …) or past the limit. */
  skipped: number;
};

/** Numbers as written by either AutoEq ("-6.8") or a hand-edited file with a decimal comma. */
const NUMBER = '([-+]?\\d+(?:[.,]\\d+)?)';
const PREAMP = new RegExp(`^preamp\\s*:\\s*${NUMBER}\\s*db`, 'i');
const FILTER = /^filter\s*\d*\s*:\s*(on|off)\s+([a-z]+)\b(.*)$/i;
const field = (name: string) => new RegExp(`\\b${name}\\s+${NUMBER}`, 'i');
const FC = field('fc');
const GAIN = field('gain');
const Q = field('q');

const TYPES: Record<string, Filter['type']> = { PK: 'PK', PEQ: 'PK', LSC: 'LSC', LS: 'LSC', LSQ: 'LSC', HSC: 'HSC', HS: 'HSC', HSQ: 'HSC' };

const read = (re: RegExp, text: string): number | null => {
  const m = re.exec(text);
  return m ? Number(m[1].replace(',', '.')) : null;
};

/** null when the text holds no filter the player can run. */
export function parseParametricEq(text: string): ParsedEq | null {
  let preamp = 0;
  let skipped = 0;
  const filters: Filter[] = [];
  for (const line of text.split(/\r?\n|\r/)) {
    const l = line.trim();
    const pre = read(PREAMP, l);
    if (pre !== null) {
      preamp = pre;
      continue;
    }
    const m = FILTER.exec(l);
    if (!m || m[1].toLowerCase() === 'off') continue;
    const type = TYPES[m[2].toUpperCase()];
    const fc = read(FC, m[3]);
    const gain = read(GAIN, m[3]);
    // A shelf written without Q has the standard slope; a peaking filter needs one.
    const q = read(Q, m[3]) ?? (type === 'PK' ? null : Math.SQRT1_2);
    const clean = type && fc !== null && gain !== null && q !== null ? cleanFilter({ type, fc, gain, q }) : null;
    if (clean && filters.length < MAX_FILTERS) filters.push(clean);
    else skipped++;
  }
  if (!filters.length) return null;
  return { curve: { kind: 'parametric', preamp: clampImportedPreamp(preamp), filters }, skipped };
}
