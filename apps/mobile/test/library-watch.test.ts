// Picking up a server rescan (core/library-watch.ts): the catalog is refetched when the health answer's song count
// changes, at most once per interval, and never for Subsonic, an unreachable server or the first answer.
import { describe, expect, mock, test } from 'bun:test';
import { QueryClient } from '@tanstack/react-query';

mock.module('../src/core/settings', () => ({
  getServerBase: () => 'https://music.example.com',
  getSubsonic: () => null,
  getJellyfin: () => null,
  isBlednifyServer: () => true,
  remoteUserOf: () => '',
  getJellyfinDeviceId: () => 'test-device',
  useServerBase: () => 'https://music.example.com',
  normalizeServerUrl: (u: string) => u,
  settingsStore: { getState: () => ({ serverUrl: 'https://music.example.com', accessToken: '', serverKind: 'blednify' }), subscribe: () => () => {} },
  kv: { getString: () => undefined, set: () => {}, remove: () => {} },
}));

const W = await import('../src/core/library-watch');

function fakeClock() {
  let t = 1_000_000;
  const timers: { at: number; fn: () => void; id: number }[] = [];
  let next = 1;
  return {
    now: () => t,
    setTimeout: (fn: () => void, ms: number) => {
      const id = next++;
      timers.push({ at: t + ms, fn, id });
      return id;
    },
    clearTimeout: (h: unknown) => {
      const i = timers.findIndex((x) => x.id === h);
      if (i >= 0) timers.splice(i, 1);
    },
    advance(ms: number) {
      t += ms;
      for (const x of timers.filter((x) => x.at <= t).sort((a, b) => a.at - b.at)) {
        timers.splice(timers.indexOf(x), 1);
        x.fn();
      }
    },
    pending: () => timers.length,
  };
}

const B = 'https://music.example.com';

describe('the watch', () => {
  test('the first answer is only remembered; the same count changes nothing', () => {
    const refreshed: string[] = [];
    const w = W.createLibraryWatch({ refresh: (b) => refreshed.push(b), clock: fakeClock() });
    w.observe(B, 221);
    w.observe(B, 221);
    expect(refreshed).toEqual([]);
  });

  test('a changed count refreshes that server’s catalog at once, up or down', () => {
    const refreshed: string[] = [];
    const clock = fakeClock();
    const w = W.createLibraryWatch({ refresh: (b) => refreshed.push(b), clock });
    w.observe(B, 221);
    w.observe(B, 222);
    expect(refreshed).toEqual([B]);
    clock.advance(W.CATALOG_REFRESH_MIN_MS);
    w.observe(B, 220);
    expect(refreshed).toEqual([B, B]);
  });

  test('changes inside the interval are folded into one refresh when it has passed (never dropped, never doubled)', () => {
    const refreshed: string[] = [];
    const clock = fakeClock();
    const w = W.createLibraryWatch({ refresh: (b) => refreshed.push(b), clock });
    w.observe(B, 1);
    w.observe(B, 2); // refresh now
    clock.advance(10_000);
    w.observe(B, 3);
    clock.advance(5_000);
    w.observe(B, 4);
    expect(refreshed.length).toBe(1);
    expect(clock.pending()).toBe(1);
    clock.advance(15_000); // 30 s since the last refresh
    expect(refreshed.length).toBe(2);
    expect(clock.pending()).toBe(0);
    // Same count as the one that was refreshed for: nothing more.
    w.observe(B, 4);
    clock.advance(60_000);
    expect(refreshed.length).toBe(2);
  });

  test('an answer without a count (token needed, server down) is ignored and does not reset what was seen', () => {
    const refreshed: string[] = [];
    const w = W.createLibraryWatch({ refresh: (b) => refreshed.push(b), clock: fakeClock() });
    w.observe(B, 10);
    w.observe(B, undefined);
    w.observe('', 12);
    w.observe(B, 10);
    expect(refreshed).toEqual([]);
  });

  test('another server starts from its own baseline, and a refresh waiting for the old one is dropped', () => {
    const refreshed: string[] = [];
    const clock = fakeClock();
    const w = W.createLibraryWatch({ refresh: (b) => refreshed.push(b), clock });
    w.observe(B, 1);
    w.observe(B, 2); // refreshed now
    w.observe(B, 3); // waits
    w.observe('https://other.example.com', 500);
    expect(clock.pending()).toBe(0);
    clock.advance(60_000);
    expect(refreshed).toEqual([B]);
    w.observe('https://other.example.com', 501);
    expect(refreshed).toEqual([B, 'https://other.example.com']);
  });
});

describe('wired to the query cache', () => {
  const health = (trackCount?: number) => ({ ok: true, name: 'blednify', version: '1', authRequired: false, trackCount });

  test('a health answer with a new count refetches the server’s catalog queries and nothing else', async () => {
    const client = new QueryClient();
    let tracks = 0;
    let other = 0;
    let albums = 0;
    await client.fetchQuery({ queryKey: ['tracks', B, '', 'added'], queryFn: async () => ++tracks });
    await client.fetchQuery({ queryKey: ['albums', B], queryFn: async () => ++albums });
    await client.fetchQuery({ queryKey: ['tracks', 'https://elsewhere.example.com', 'all'], queryFn: async () => ++other });
    const stop = W.startLibraryWatch(client, () => false);
    await client.fetchQuery({ queryKey: ['health', B, ''], queryFn: async () => health(10), staleTime: 0 });
    expect(client.getQueryState(['tracks', B, '', 'added'])?.isInvalidated).toBe(false);
    await client.fetchQuery({ queryKey: ['health', B, ''], queryFn: async () => health(11), staleTime: 0 });
    // Marked stale (they refetch when shown, or now if on screen); the other server's list is untouched.
    expect(client.getQueryState(['tracks', B, '', 'added'])?.isInvalidated).toBe(true);
    expect(client.getQueryState(['albums', B])?.isInvalidated).toBe(true);
    expect(client.getQueryState(['tracks', 'https://elsewhere.example.com', 'all'])?.isInvalidated).toBe(false);
    expect([tracks, albums, other]).toEqual([1, 1, 1]);
    stop();
  });

  test('the answer already in the cache is the baseline, so the first change after the start is caught', async () => {
    const client = new QueryClient();
    await client.fetchQuery({ queryKey: ['albums', B], queryFn: async () => 1 });
    await client.fetchQuery({ queryKey: ['health', B, ''], queryFn: async () => health(10) });
    const stop = W.startLibraryWatch(client, () => false);
    await client.fetchQuery({ queryKey: ['health', B, ''], queryFn: async () => health(11), staleTime: 0 });
    expect(client.getQueryState(['albums', B])?.isInvalidated).toBe(true);
    stop();
  });

  test('a Subsonic server does nothing', async () => {
    const client = new QueryClient();
    await client.fetchQuery({ queryKey: ['albums', B], queryFn: async () => 1 });
    const stop = W.startLibraryWatch(client, () => true);
    await client.fetchQuery({ queryKey: ['health', B, 's'], queryFn: async () => health(10), staleTime: 0 });
    await client.fetchQuery({ queryKey: ['health', B, 's'], queryFn: async () => health(99), staleTime: 0 });
    stop();
    expect(client.getQueryState(['albums', B])?.isInvalidated).toBe(false);
  });

  test('answers without a count and an unchanged count do nothing', async () => {
    const client = new QueryClient();
    await client.fetchQuery({ queryKey: ['albums', B], queryFn: async () => 1 });
    const stop = W.startLibraryWatch(client, () => false);
    for (const n of [undefined, undefined, 5, 5]) await client.fetchQuery({ queryKey: ['health', B, 'a'], queryFn: async () => health(n), staleTime: 0 });
    stop();
    expect(client.getQueryState(['albums', B])?.isInvalidated).toBe(false);
  });

  test('a stopped watch stays stopped', async () => {
    const client = new QueryClient();
    await client.fetchQuery({ queryKey: ['albums', B], queryFn: async () => 1 });
    W.startLibraryWatch(client, () => false)();
    for (const n of [1, 2]) await client.fetchQuery({ queryKey: ['health', B, 'a'], queryFn: async () => health(n), staleTime: 0 });
    expect(client.getQueryState(['albums', B])?.isInvalidated).toBe(false);
  });
});
