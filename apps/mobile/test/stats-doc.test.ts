import { describe, expect, test } from 'bun:test';

import {
  addDays,
  dayOf,
  docFor,
  mergeStats,
  personaOf,
  statsUpToDate,
  summarize,
  utf8Decode,
  utf8Encode,
  type Partition,
  type StatsDoc,
} from '../src/core/stats-doc';

const info = (t: string, a: string, al = 'Album', ai = `al-${al}`) => ({ t, a, al, ai, ri: `ar-${a}`, d: 200_000 });
const part = (rev: number, days: Partition['days'], tracks: Partition['tracks'] = {}): Partition => ({ rev, days, tracks });
const doc = (clearedAt: number, devices: Record<string, Partition>): StatsDoc => ({ v: 1, clearedAt, devices });

describe('mergeStats', () => {
  test('takes other devices from the server, newer rev wins, own partition never comes from the server', () => {
    const local = { clearedAt: 0, others: { b: part(5, {}), c: part(1, {}) } };
    const remote = doc(0, { me: part(99, {}), b: part(3, {}), c: part(2, {}), d: part(1, {}) });
    const r = mergeStats(local, remote, 'me');
    expect(r.wipeLocal).toBe(false);
    expect(Object.keys(r.others).sort()).toEqual(['b', 'c', 'd']);
    expect(r.others.b.rev).toBe(5);
    expect(r.others.c.rev).toBe(2);
    expect(r.others.me).toBeUndefined();
  });

  test('a clear made elsewhere wipes this device and drops old partitions', () => {
    const local = { clearedAt: 0, others: { b: part(5, { '2026-01-01': { t: {}, h: {} } }) } };
    const r = mergeStats(local, doc(100, { c: part(1, {}) }), 'me');
    expect(r.wipeLocal).toBe(true);
    expect(r.clearedAt).toBe(100);
    expect(Object.keys(r.others)).toEqual(['c']);
  });

  test('a server copy from before this device cleared is ignored', () => {
    const local = { clearedAt: 200, others: {} };
    const r = mergeStats(local, doc(100, { b: part(9, {}) }), 'me');
    expect(r).toEqual({ clearedAt: 200, others: {}, wipeLocal: false });
  });

  test('statsUpToDate compares clear stamp and revs', () => {
    const next = docFor(0, { b: part(2, {}) }, 'me', part(3, {}));
    expect(statsUpToDate(next, doc(0, { b: part(2, {}), me: part(3, {}) }))).toBe(true);
    expect(statsUpToDate(next, doc(0, { b: part(2, {}), me: part(2, {}) }))).toBe(false);
    expect(statsUpToDate(next, doc(1, { b: part(2, {}), me: part(3, {}) }))).toBe(false);
    expect(statsUpToDate(next, null)).toBe(false);
  });
});

describe('summarize', () => {
  const tracks = {
    'r:1': info('One', 'Beyoncé', 'A'),
    'r:2': info('Two', 'BEYONCE', 'A'),
    'r:3': info('Three', 'Other', 'B'),
  };
  const phone = part(
    1,
    {
      '2026-01-01': { t: { 'r:3': [1, 60_000] }, h: { '9': 60_000 } },
      '2026-03-02': { t: { 'r:1': [3, 600_000], 'r:3': [1, 100_000] }, h: { '23': 700_000 } },
      '2026-03-03': { t: { 'r:1': [1, 200_000] }, h: { '1': 200_000 } },
    },
    tracks,
  );
  const web = part(1, { '2026-03-03': { t: { 'r:2': [2, 400_000] }, h: { '22': 400_000 } } }, tracks);

  test('sums devices inside the range only and ranks by plays', () => {
    const s = summarize([phone, web], { from: '2026-03-01', to: '2026-03-31' });
    expect(s.plays).toBe(7);
    expect(s.ms).toBe(1_300_000);
    expect(s.tracks.map((t) => t.key)).toEqual(['r:1', 'r:2', 'r:3']);
    expect(s.tracks[0].plays).toBe(4);
    // Accents and case don't split an artist.
    expect(s.artists[0]).toMatchObject({ name: 'Beyoncé', plays: 6, tracks: 2 });
    expect(s.albums[0]).toMatchObject({ title: 'A', plays: 6 });
    expect(s.activeDays).toBe(2);
    expect(s.busiestDay).toEqual({ day: '2026-03-02', ms: 700_000 });
    expect(s.longestStreak).toEqual({ days: 2, from: '2026-03-02', to: '2026-03-03' });
    // r:3 was first heard in January, so it is no discovery in March.
    expect(s.discoveries).toBe(2);
    expect(s.firstDay).toBe('2026-01-01');
    expect(s.hours[23]).toBe(700_000);
    // 2026-03-02 is a Monday.
    expect(s.weekdays[0]).toBe(700_000);
    expect(s.daily).toHaveLength(31);
  });

  test('"All time" walks from the first day with data, not from the range start', () => {
    const s = summarize([phone], { from: '1970-01-01', to: '2026-03-03' });
    expect(s.daily[0].day).toBe('2026-01-01');
    expect(s.plays).toBe(6);
  });

  test('empty data', () => {
    const s = summarize([], { from: '2026-01-01', to: '2026-01-31' });
    expect(s.ms).toBe(0);
    expect(s.tracks).toEqual([]);
    expect(s.longestStreak).toBeNull();
    expect(personaOf(s)).toBeNull();
  });

  test('persona: night listening wins', () => {
    const s = summarize([phone, web], { from: '2026-03-01', to: '2026-03-31' });
    expect(personaOf(s)?.title).toBe('Night owl');
  });
});

describe('days', () => {
  test('dayOf / addDays cross month and year ends', () => {
    expect(dayOf(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29');
  });
});

describe('utf8', () => {
  test('round-trips text with Cyrillic, emoji and quotes', () => {
    const s = JSON.stringify({ t: 'Океан Ельзи — «Обійми» 🎧', a: 'x"y' });
    expect(utf8Decode(utf8Encode(s))).toBe(s);
    expect(utf8Encode(s)).toEqual(new TextEncoder().encode(s));
  });
});
