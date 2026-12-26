import { addDays, dayOf, parseDay, type DayRange } from '@/core';
import { language, locale, msg, t, tx } from '@/i18n';

/** Range presets of the stats page. `y2025`: that calendar year. */
export type RangePreset = 'month' | '30d' | 'year' | 'all' | 'custom' | `y${number}`;

const MONTHS = [
  msg('January'), msg('February'), msg('March'), msg('April'), msg('May'), msg('June'),
  msg('July'), msg('August'), msg('September'), msg('October'), msg('November'), msg('December'),
];
/** The short names, apart from the long ones: "May" is both. */
const shortMonth = (m: number) =>
  [
    tx('short month', 'Jan'), tx('short month', 'Feb'), tx('short month', 'Mar'), tx('short month', 'Apr'),
    tx('short month', 'May'), tx('short month', 'Jun'), tx('short month', 'Jul'), tx('short month', 'Aug'),
    tx('short month', 'Sep'), tx('short month', 'Oct'), tx('short month', 'Nov'), tx('short month', 'Dec'),
  ][m]!;

export const ALL_TIME_FROM = '1970-01-01';

export function presetRange(p: RangePreset, today = dayOf(new Date())): DayRange {
  const year = today.slice(0, 4);
  if (p === 'month') return { from: `${today.slice(0, 7)}-01`, to: today };
  if (p === '30d') return { from: addDays(today, -29), to: today };
  if (p === 'year') return { from: `${year}-01-01`, to: today };
  if (p === 'all' || p === 'custom') return { from: ALL_TIME_FROM, to: today };
  return { from: `${p.slice(1)}-01-01`, to: `${p.slice(1)}-12-31` };
}

/** "Dec 9", or "Dec 9, 2025" outside the current year. */
export function shortDay(day: string, withYear = day.slice(0, 4) !== String(new Date().getFullYear())): string {
  const d = parseDay(day);
  const date = t('{month} {day}', { month: shortMonth(d.getMonth()), day: d.getDate() });
  return withYear ? t('{date}, {year}', { date, year: d.getFullYear() }) : date;
}

/** "Mon, Dec 9" */
export function longDay(day: string): string {
  const d = parseDay(day);
  return t('{weekday}, {date}', { weekday: t(WEEKDAYS[(d.getDay() + 6) % 7]!), date: shortDay(day) });
}

export const monthName = (m: number) => t(MONTHS[m]!);

/** What the range is called on the story's first card: "2026", "December", "Last 30 days", "Dec 1 – Dec 9". */
export function rangeTitle(range: DayRange, preset?: RangePreset): string {
  if (preset === 'all' || range.from === ALL_TIME_FROM) return t('All time');
  if (preset === '30d') return t('Last 30 days');
  const [fy, fm, fd] = range.from.split('-');
  const [ty, tm] = range.to.split('-');
  if (fm === '01' && fd === '01' && fy === ty && (range.to.endsWith('-12-31') || preset === 'year')) return fy;
  if (fd === '01' && fy === ty && fm === tm) return `${monthName(Number(fm) - 1)}${fy === String(new Date().getFullYear()) ? '' : ` ${fy}`}`;
  if (range.from === range.to) return shortDay(range.from);
  return `${shortDay(range.from, fy !== ty || fy !== String(new Date().getFullYear()))} – ${shortDay(range.to)}`;
}

/** "12,345 minutes" style: whole minutes. */
export const minutesOf = (ms: number) => Math.round(ms / 60_000);

/** "2 hr 10 min", "45 min", "under a minute". */
export function listenTime(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 1) return t('under a minute');
  if (min < 60) return t('{n} min', { n: min });
  const h = Math.floor(min / 60);
  const m = min % 60;
  const hours = h.toLocaleString(locale());
  return m ? t('{h} hr {m} min', { h: hours, m }) : t('{h} hr', { h: hours });
}

export function hourLabel(h: number): string {
  // Only English counts the hours in halves of a day.
  if (language() !== 'en') return `${String(h).padStart(2, '0')}:00`;
  if (h === 0) return '12 AM';
  if (h === 12) return '12 PM';
  return h < 12 ? `${h} AM` : `${h - 12} PM`;
}

export const WEEKDAYS = [msg('Mon'), msg('Tue'), msg('Wed'), msg('Thu'), msg('Fri'), msg('Sat'), msg('Sun')];
