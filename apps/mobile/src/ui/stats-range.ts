import { addDays, dayOf, parseDay, type DayRange } from '@/core';

/** Range presets of the stats page. `y2025`: that calendar year. */
export type RangePreset = 'month' | '30d' | 'year' | 'all' | 'custom' | `y${number}`;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT = MONTHS.map((m) => m.slice(0, 3));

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
  return `${SHORT[d.getMonth()]} ${d.getDate()}${withYear ? `, ${d.getFullYear()}` : ''}`;
}

/** "Mon, Dec 9" */
export function longDay(day: string): string {
  const d = parseDay(day);
  return `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()]}, ${shortDay(day)}`;
}

export const monthName = (m: number) => MONTHS[m];

/** What the range is called on the story's first card: "2026", "December", "Last 30 days", "Dec 1 – Dec 9". */
export function rangeTitle(range: DayRange, preset?: RangePreset): string {
  if (preset === 'all' || range.from === ALL_TIME_FROM) return 'All time';
  if (preset === '30d') return 'Last 30 days';
  const [fy, fm, fd] = range.from.split('-');
  const [ty, tm] = range.to.split('-');
  if (fm === '01' && fd === '01' && fy === ty && (range.to.endsWith('-12-31') || preset === 'year')) return fy;
  if (fd === '01' && fy === ty && fm === tm) return `${MONTHS[Number(fm) - 1]}${fy === String(new Date().getFullYear()) ? '' : ` ${fy}`}`;
  if (range.from === range.to) return shortDay(range.from);
  return `${shortDay(range.from, fy !== ty || fy !== String(new Date().getFullYear()))} – ${shortDay(range.to)}`;
}

/** "12,345 minutes" style: whole minutes. */
export const minutesOf = (ms: number) => Math.round(ms / 60_000);

/** "2 hr 10 min", "45 min", "under a minute". */
export function listenTime(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 1) return 'under a minute';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h.toLocaleString()} hr ${m} min` : `${h.toLocaleString()} hr`;
}

export function hourLabel(h: number): string {
  if (h === 0) return '12 AM';
  if (h === 12) return '12 PM';
  return h < 12 ? `${h} AM` : `${h - 12} PM`;
}

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
