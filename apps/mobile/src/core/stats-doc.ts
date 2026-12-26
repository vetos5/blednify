
import { t } from '@/i18n';/**
 * Listening stats ("Wrapped"): the document and its maths (pure: no device or network access, unit-tested).
 *
 * Nothing about single listens is kept anywhere: only per-day totals. A day holds, per song, how often it was played
 * and how long it was listened to, and how long music played in each hour of that day (local time). Each device owns
 * one partition; the synced document holds every device's partition, so merging never double counts: a device's own
 * partition always comes from the device, others' from whichever copy has the higher `rev`.
 *
 * Clearing the history stamps the document with `clearedAt`; a copy cleared later wins outright, and a device that
 * learns about a newer clear drops what it had.
 */

/** Short keys: the document is encrypted and synced whole. */
export type StatTrack = {
  /** title */
  t: string;
  /** artist */
  a: string;
  /** album */
  al: string;
  /** album id */
  ai: string;
  /** artist id */
  ri: string;
  /** duration ms */
  d: number;
  /** has artwork (remote songs) */
  art?: 1;
};

/** Per song: [plays, ms listened]. Per hour ("0".."23"): ms listened. */
export type DayStats = { t: Record<string, [number, number]>; h: Record<string, number> };

export type Partition = { rev: number; days: Record<string, DayStats>; tracks: Record<string, StatTrack> };

export type StatsDoc = { v: 1; clearedAt: number; devices: Record<string, Partition> };

export const emptyPartition = (): Partition => ({ rev: 0, days: {}, tracks: {} });

export function isStatsDoc(x: unknown): x is StatsDoc {
  if (!x || typeof x !== 'object') return false;
  const d = x as Partial<StatsDoc>;
  return d.v === 1 && typeof d.clearedAt === 'number' && !!d.devices && typeof d.devices === 'object';
}

/**
 * What a device should hold after seeing `remote`: other devices' partitions (newer rev wins), and whether its own
 * data predates a clear made elsewhere (`wipeLocal`). Partitions from before the newest clear are dropped.
 */
export function mergeStats(
  local: { clearedAt: number; others: Record<string, Partition> },
  remote: StatsDoc | null,
  me: string,
): { clearedAt: number; others: Record<string, Partition>; wipeLocal: boolean } {
  if (!remote || remote.clearedAt < local.clearedAt) return { clearedAt: local.clearedAt, others: local.others, wipeLocal: false };
  const wipeLocal = remote.clearedAt > local.clearedAt;
  const others: Record<string, Partition> = wipeLocal ? {} : { ...local.others };
  for (const [id, p] of Object.entries(remote.devices)) {
    if (id === me) continue;
    const mine = others[id];
    if (!mine || p.rev > mine.rev) others[id] = p;
  }
  return { clearedAt: remote.clearedAt, others, wipeLocal };
}

/** The copy to store on the server: every device's partition, this one's from the device. */
export function docFor(clearedAt: number, others: Record<string, Partition>, me: string, mine: Partition): StatsDoc {
  return { v: 1, clearedAt, devices: { ...others, [me]: mine } };
}

/** Whether the server copy already says everything `next` does (nothing to push). */
export function statsUpToDate(next: StatsDoc, remote: StatsDoc | null): boolean {
  if (!remote || remote.clearedAt !== next.clearedAt) return false;
  for (const [id, p] of Object.entries(next.devices)) if (remote.devices[id]?.rev !== p.rev) return false;
  return true;
}

// ---------------------------------------------------------------------------------------------
// Days

/** `YYYY-MM-DD` of a local date. */
export function dayOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function parseDay(day: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(day: string, n: number): string {
  const d = parseDay(day);
  d.setDate(d.getDate() + n);
  return dayOf(d);
}

/** Calendar days from `a` to `b` (b - a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((parseDay(b).getTime() - parseDay(a).getTime()) / 86_400_000);
}

export type DayRange = { from: string; to: string };

// ---------------------------------------------------------------------------------------------
// Summary

export type TopTrack = { key: string; info: StatTrack; plays: number; ms: number };
export type TopArtist = { name: string; plays: number; ms: number; tracks: number; topTrack: string };
export type TopAlbum = { id: string; title: string; artist: string; plays: number; ms: number; topTrack: string };

export type Summary = {
  range: DayRange;
  ms: number;
  plays: number;
  activeDays: number;
  tracks: TopTrack[];
  artists: TopArtist[];
  albums: TopAlbum[];
  /** ms per local hour 0..23. */
  hours: number[];
  /** ms per weekday, Monday first. */
  weekdays: number[];
  /** ms per day of the range, in order (days without music are 0). */
  daily: { day: string; ms: number }[];
  busiestDay: { day: string; ms: number } | null;
  longestStreak: { days: number; from: string; to: string } | null;
  /** Songs first played (ever, on any device) inside the range. */
  discoveries: number;
  /** First and last day with any music, over all data (for presets like "All time"). */
  firstDay: string | null;
};

/** Accent- and punctuation-insensitive artist name, so "Beyoncé" and "BEYONCE" count as one. */
export function foldName(name: string): string {
  const s = name.normalize('NFKD').toLowerCase().replace(/\p{M}+/gu, '');
  return s.replace(/[^\p{L}\p{N}]+/gu, '') || s.trim();
}

/** Days that have any data, over all partitions, sorted. */
export function daysWithData(parts: readonly Partition[]): string[] {
  const set = new Set<string>();
  for (const p of parts) for (const d of Object.keys(p.days)) set.add(d);
  return [...set].sort();
}

export function summarize(parts: readonly Partition[], range: DayRange): Summary {
  const info: Record<string, StatTrack> = {};
  for (const p of parts) Object.assign(info, p.tracks);

  const perTrack = new Map<string, { plays: number; ms: number }>();
  const perDay = new Map<string, number>();
  const hours = new Array<number>(24).fill(0);
  const weekdays = new Array<number>(7).fill(0);
  const firstSeen = new Map<string, string>();
  let firstDay: string | null = null;

  for (const p of parts) {
    for (const [day, ds] of Object.entries(p.days)) {
      if (!firstDay || day < firstDay) firstDay = day;
      for (const key of Object.keys(ds.t)) {
        const seen = firstSeen.get(key);
        if (!seen || day < seen) firstSeen.set(key, day);
      }
      if (day < range.from || day > range.to) continue;
      let dayMs = 0;
      for (const [key, [plays, ms]] of Object.entries(ds.t)) {
        const t = perTrack.get(key);
        if (t) {
          t.plays += plays;
          t.ms += ms;
        } else perTrack.set(key, { plays, ms });
        dayMs += ms;
      }
      for (const [h, ms] of Object.entries(ds.h)) {
        const i = Number(h);
        if (i >= 0 && i < 24) hours[i] += ms;
      }
      perDay.set(day, (perDay.get(day) ?? 0) + dayMs);
      weekdays[(parseDay(day).getDay() + 6) % 7] += dayMs;
    }
  }

  const byPlays = <T extends { plays: number; ms: number }>(a: T, b: T) => b.plays - a.plays || b.ms - a.ms;
  const tracks: TopTrack[] = [...perTrack]
    .filter(([key]) => info[key])
    .map(([key, v]) => ({ key, info: info[key], ...v }))
    .filter((t) => t.plays > 0 || t.ms > 0)
    .sort(byPlays);

  const artists = new Map<string, TopArtist & { best: number }>();
  const albums = new Map<string, TopAlbum & { best: number }>();
  for (const t of tracks) {
    const ak = foldName(t.info.a) || t.info.a;
    const a = artists.get(ak);
    if (!a) artists.set(ak, { name: t.info.a, plays: t.plays, ms: t.ms, tracks: 1, topTrack: t.key, best: t.plays });
    else {
      a.plays += t.plays;
      a.ms += t.ms;
      a.tracks++;
    }
    if (!t.info.al) continue;
    const bk = `${t.key.slice(0, 2)}${t.info.ai || foldName(t.info.al)}`;
    const b = albums.get(bk);
    if (!b) albums.set(bk, { id: t.info.ai, title: t.info.al, artist: t.info.a, plays: t.plays, ms: t.ms, topTrack: t.key, best: t.plays });
    else {
      b.plays += t.plays;
      b.ms += t.ms;
    }
  }
  const strip = <T extends { best: number }>({ best: _best, ...rest }: T) => rest;

  const daily: { day: string; ms: number }[] = [];
  let busiestDay: Summary['busiestDay'] = null;
  let streak: Summary['longestStreak'] = null;
  let runFrom: string | null = null;
  let runLen = 0;
  const last = range.to;
  // Clip the walk to days that can hold data, so "All time" from 1970 doesn't loop over decades.
  const start = firstDay && firstDay > range.from ? firstDay : range.from;
  if (start <= last && daysBetween(start, last) <= 366 * 50) {
    for (let day = start; day <= last; day = addDays(day, 1)) {
      const ms = perDay.get(day) ?? 0;
      daily.push({ day, ms });
      if (ms > 0 && (!busiestDay || ms > busiestDay.ms)) busiestDay = { day, ms };
      if (ms > 0) {
        if (!runFrom) runFrom = day;
        runLen++;
        if (!streak || runLen > streak.days) streak = { days: runLen, from: runFrom, to: day };
      } else {
        runFrom = null;
        runLen = 0;
      }
    }
  }

  let discoveries = 0;
  for (const key of perTrack.keys()) {
    const d = firstSeen.get(key);
    if (d && d >= range.from && d <= range.to) discoveries++;
  }

  return {
    range,
    ms: tracks.reduce((s, t) => s + t.ms, 0),
    plays: tracks.reduce((s, t) => s + t.plays, 0),
    activeDays: [...perDay.values()].filter((ms) => ms > 0).length,
    tracks,
    artists: [...artists.values()].sort(byPlays).map(strip),
    albums: [...albums.values()].sort(byPlays).map(strip),
    hours,
    weekdays,
    daily,
    busiestDay,
    longestStreak: streak,
    discoveries,
    firstDay,
  };
}

// ---------------------------------------------------------------------------------------------
// Story copy

export type Persona = { title: string; line: string };

/** A one-line listening personality from when and how the music played. */
export function personaOf(s: Pick<Summary, 'hours' | 'tracks' | 'plays' | 'ms'>): Persona | null {
  if (s.ms <= 0) return null;
  const sum = (from: number, to: number) => {
    let ms = 0;
    for (let h = from; h !== to; h = (h + 1) % 24) ms += s.hours[h];
    return ms;
  };
  const night = sum(22, 4) / s.ms;
  const morning = sum(5, 10) / s.ms;
  const top5 = s.tracks.slice(0, 5).reduce((n, t) => n + t.plays, 0);
  const loyal = s.plays >= 20 && top5 / s.plays > 0.45;
  const explorer = s.plays >= 20 && s.tracks.length / s.plays > 0.7;
  if (night >= 0.35) return { title: t('Night owl'), line: t('Your music comes alive after dark.') };
  if (morning >= 0.35) return { title: t('Early bird'), line: t('You start the day with a soundtrack.') };
  if (loyal) return { title: t('Loyalist'), line: t('When you love a song, you really love it.') };
  if (explorer) return { title: t('Explorer'), line: t('Always on to the next new sound.') };
  const peak = s.hours.indexOf(Math.max(...s.hours));
  if (peak >= 17 && peak < 22) return { title: t('Evening listener'), line: t('Your music winds the day down.') };
  return { title: t('All-day listener'), line: t('There’s always something playing.') };
}

// ---------------------------------------------------------------------------------------------
// UTF-8 (the cipher works on bytes; Hermes has no TextDecoder everywhere)

export function utf8Encode(s: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c >= 0xd800 && c < 0xdc00 && i + 1 < s.length) {
      const n = s.charCodeAt(i + 1);
      if (n >= 0xdc00 && n < 0xe000) {
        c = 0x10000 + ((c - 0xd800) << 10) + (n - 0xdc00);
        i++;
      }
    }
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return Uint8Array.from(out);
}

export function utf8Decode(b: Uint8Array): string {
  let out = '';
  const CHUNK = 8192;
  const codes: number[] = [];
  const flush = () => {
    out += String.fromCharCode(...codes);
    codes.length = 0;
  };
  for (let i = 0; i < b.length; ) {
    const c = b[i++];
    let cp: number;
    if (c < 0x80) cp = c;
    else if (c < 0xe0) cp = ((c & 31) << 6) | (b[i++] & 63);
    else if (c < 0xf0) cp = ((c & 15) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63);
    else cp = ((c & 7) << 18) | ((b[i++] & 63) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63);
    if (cp >= 0x10000) {
      cp -= 0x10000;
      codes.push(0xd800 + (cp >> 10), 0xdc00 + (cp & 1023));
    } else codes.push(cp);
    if (codes.length >= CHUNK) flush();
  }
  flush();
  return out;
}
