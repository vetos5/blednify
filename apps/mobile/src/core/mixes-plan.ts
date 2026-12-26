import { addDays, type Partition, type StatTrack } from './stats-doc';
import { msg } from '@/i18n';

/**
 * "Made for you" mixes, built only from the listening stats on this device (and the user's other devices, merged):
 * nothing is asked of the server. Pure, so the rules are unit-tested (test/mixes-plan.test.ts).
 */

export type MixId = 'on-repeat' | 'forgotten';
export const MIX_IDS: readonly MixId[] = ['on-repeat', 'forgotten'];

export const MIX_INFO: Record<MixId, { title: string; description: string }> = {
  'on-repeat': { title: msg('On repeat'), description: msg('Your most played, last 30 days') },
  forgotten: { title: msg('Forgotten favorites'), description: msg('Loved once, not heard lately') },
};

/** A mix shows once it has this many songs; fewer looks like a glitch, not a mix. */
export const MIX_MIN = 4;
export const MIX_MAX = 50;
const RECENT_DAYS = 30;
/** Played at least this often (all time) to count as a favorite… */
const FAVORITE_PLAYS = 3;
/** …and not played for this many days to count as forgotten. */
const FORGOTTEN_AFTER_DAYS = 30;

export type MixEntry = { key: string; info: StatTrack };

export function planMixes(parts: readonly Partition[], today: string, liked: ReadonlySet<string>): Record<MixId, MixEntry[]> {
  const info: Record<string, StatTrack> = {};
  for (const p of parts) Object.assign(info, p.tracks);
  const recentFrom = addDays(today, -(RECENT_DAYS - 1));
  const forgottenBefore = addDays(today, -FORGOTTEN_AFTER_DAYS);

  const recent = new Map<string, { plays: number; ms: number }>();
  const all = new Map<string, { plays: number; ms: number; last: string }>();
  for (const p of parts) {
    for (const [day, ds] of Object.entries(p.days)) {
      if (day > today) continue;
      for (const [key, [plays, ms]] of Object.entries(ds.t)) {
        const a = all.get(key);
        if (a) {
          a.plays += plays;
          a.ms += ms;
          if (day > a.last) a.last = day;
        } else all.set(key, { plays, ms, last: day });
        if (day >= recentFrom) {
          const r = recent.get(key);
          if (r) {
            r.plays += plays;
            r.ms += ms;
          } else recent.set(key, { plays, ms });
        }
      }
    }
  }

  const byPlays = (a: { plays: number; ms: number }, b: { plays: number; ms: number }) => b.plays - a.plays || b.ms - a.ms;
  const entries = (list: [string, unknown][]) => list.filter(([k]) => info[k]).slice(0, MIX_MAX).map(([key]) => ({ key, info: info[key] }));

  const onRepeat = [...recent].filter(([, v]) => v.plays >= 2).sort(([, a], [, b]) => byPlays(a, b));
  const forgotten = [...all]
    .filter(([key, v]) => v.last < forgottenBefore && (v.plays >= FAVORITE_PLAYS || (liked.has(key) && v.plays >= 1)))
    .sort(([ka, a], [kb, b]) => Number(liked.has(kb)) - Number(liked.has(ka)) || byPlays(a, b));

  return { 'on-repeat': entries(onRepeat), forgotten: entries(forgotten) };
}
