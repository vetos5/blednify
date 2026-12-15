// The pure part of the server catalog (core/catalog-pure.ts): paging, why a list can't be shown, de-duplication.
import { describe, expect, mock, test } from 'bun:test';

mock.module('../src/core/settings', () => ({
  getServerBase: () => 'https://music.example.com',
  getSubsonic: () => null,
  getJellyfin: () => null,
  isBlednifyServer: () => true,
  remoteUserOf: () => '',
  getJellyfinDeviceId: () => 'test-device',
  useServerBase: () => 'https://music.example.com',
  normalizeServerUrl: (u: string) => u,
  settingsStore: { getState: () => ({ serverUrl: 'https://music.example.com', accessToken: '' }), subscribe: () => () => {} },
  kv: { getString: () => undefined, set: () => {}, remove: () => {} },
}));

const { ApiError } = await import('../src/core/api');
const C = await import('../src/core/catalog-pure');

describe('why server content cannot be shown', () => {
  const err = (status: number) => ({ isError: true, data: undefined, error: new ApiError('x', status) });
  test('nothing is wrong while the query works or has data to show, even if a refresh failed', () => {
    expect(C.listUnreachable({ isError: false, data: undefined, error: null })).toBe(false);
    expect(C.listUnreachable({ isError: true, data: [1], error: new ApiError('x', 500) })).toBe(false);
    expect(C.failedToReach({ isError: true, data: [1], error: new ApiError('x', 401) })).toBe(false);
  });
  test('a refused token (401, 403) is "refused"; anything else, including a network error, is "offline"', () => {
    for (const q of [C.listUnreachable, C.failedToReach]) {
      expect(q(err(401))).toBe('refused');
      expect(q(err(403))).toBe('refused');
      expect(q(err(500))).toBe('offline');
      expect(q({ isError: true, data: undefined, error: new TypeError('Network request failed') })).toBe('offline');
      expect(q({ isError: true, data: undefined, error: new ApiError('Server did not respond in time') })).toBe('offline');
    }
  });
  test('an album or artist that is not found (404) is not an outage, but a whole list that 404s is', () => {
    expect(C.failedToReach(err(404))).toBe(false);
    expect(C.listUnreachable(err(404))).toBe('offline');
  });
});

describe('paging', () => {
  test('the next offset continues after what was loaded and ends at the total or on an empty page', () => {
    expect(C.nextOffset({ offset: 0, items: new Array(100), total: 250 })).toBe(100);
    expect(C.nextOffset({ offset: 200, items: new Array(50), total: 250 })).toBeUndefined();
    expect(C.nextOffset({ offset: 100, items: [], total: 250 })).toBeUndefined();
  });

  test('a whole list is read page by page at the right offsets', async () => {
    const all = Array.from({ length: 1203 }, (_, i) => i);
    const offsets: number[] = [];
    const got = await C.fetchAllPages(async (offset) => {
      offsets.push(offset);
      return { items: all.slice(offset, offset + 500), total: all.length };
    });
    expect(got).toEqual(all);
    expect(offsets).toEqual([0, 500, 1000]);
  });

  test('an empty library is one request; a server that keeps answering empty pages ends the loop', async () => {
    let calls = 0;
    expect(await C.fetchAllPages(async () => (calls++, { items: [], total: 0 }))).toEqual([]);
    expect(calls).toBe(1);
    calls = 0;
    // total says 10 but the pages stop (items were deleted while paging): no endless loop.
    const got = await C.fetchAllPages(async (offset) => (calls++, { items: offset === 0 ? [1, 2, 3] : [], total: 10 }));
    expect(got).toEqual([1, 2, 3]);
    expect(calls).toBe(2);
  });

  test('a failing page fails the whole read (nothing half-loaded is cached as the list)', async () => {
    await expect(
      C.fetchAllPages(async (offset) => {
        if (offset > 0) throw new ApiError('HTTP 500', 500);
        return { items: [1, 2], total: 4 };
      }),
    ).rejects.toThrow('HTTP 500');
  });
});

describe('dedupeById', () => {
  test('one entry per origin and id, first wins; the same id from another origin stays', () => {
    const a = { id: '1', origin: 'local' as const, title: 'mine' };
    const b = { id: '1', origin: 'remote' as const, title: 'server' };
    const c = { id: '1', origin: 'local' as const, title: 'dup' };
    expect(C.dedupeById([a, b, c])).toEqual([a, b]);
  });
});

describe('what a search shows while the next answer loads', () => {
  const key = (base: string, term: string, id = 'blednify') => ['search', base, term, id] as const;
  const old = { tracks: ['a'] };

  test('typing more keeps the last results of the same server', () => {
    expect(C.searchPlaceholder(old, key('https://a', 'ju'), key('https://a', 'jus'))).toBe(old);
  });
  test('another address, or another kind of server or login at the same address, drops them at once', () => {
    expect(C.searchPlaceholder(old, key('https://a', 'just'), key('https://b', 'just'))).toBeUndefined();
    expect(C.searchPlaceholder(old, key('https://a', 'just', 'jellyfin:u1'), key('https://a', 'just', 'blednify'))).toBeUndefined();
    expect(C.searchPlaceholder(old, key('https://a', 'just', 'subsonic:demo'), key('https://a', 'just', 'subsonic:other'))).toBeUndefined();
  });
  test('nothing before: nothing to keep', () => {
    expect(C.searchPlaceholder(undefined, undefined, key('https://a', 'x'))).toBeUndefined();
    expect(C.searchPlaceholder(old, undefined, key('https://a', 'x'))).toBeUndefined();
  });
  test('the identity tells the kinds and users apart', () => {
    expect(C.serverIdentity({ serverKind: 'blednify', subsonic: null, jellyfin: null })).toBe('blednify');
    expect(C.serverIdentity({ serverKind: 'subsonic', subsonic: { user: 'demo' }, jellyfin: null })).toBe('subsonic:demo');
    expect(C.serverIdentity({ serverKind: 'jellyfin', subsonic: null, jellyfin: { userId: 'u1' } })).toBe('jellyfin:u1');
  });
  test('wired to a real query: the old server\'s results are not shown for the new key, the same server\'s are', async () => {
    const { QueryClient, QueryObserver } = await import('@tanstack/react-query');
    const client = new QueryClient();
    const results = (base: string, id: string) =>
      new QueryObserver(client, {
        queryKey: key(base, 'just', id),
        queryFn: async () => ({ tracks: [`${id}-${base}`] }),
        placeholderData: (prev, prevQuery) => C.searchPlaceholder(prev, prevQuery?.queryKey, key(base, 'just', id)),
      });
    const obs = results('https://a', 'jellyfin:u1');
    await new Promise<void>((resolve) => {
      const un = obs.subscribe((r) => r.data && (un(), resolve()));
    });
    expect(obs.getCurrentResult().data).toEqual({ tracks: ['jellyfin:u1-https://a'] });
    obs.setOptions({
      queryKey: key('https://a', 'justb', 'jellyfin:u1'),
      queryFn: () => new Promise(() => {}),
      placeholderData: (prev, prevQuery) => C.searchPlaceholder(prev, prevQuery?.queryKey, key('https://a', 'justb', 'jellyfin:u1')),
    });
    expect(obs.getCurrentResult().data).toEqual({ tracks: ['jellyfin:u1-https://a'] }); // same server: kept
    obs.setOptions({
      queryKey: key('https://a', 'justb', 'blednify'),
      queryFn: () => new Promise(() => {}),
      placeholderData: (prev, prevQuery) => C.searchPlaceholder(prev, prevQuery?.queryKey, key('https://a', 'justb', 'blednify')),
    });
    expect(obs.getCurrentResult().data).toBeUndefined(); // another server: gone
    client.clear();
  });
});
