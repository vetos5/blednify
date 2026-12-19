// The app's Jellyfin client and sync (jellyfin.ts, jellyfin-sync.ts: now playing, the plays queue, favourites) against a
// REAL Jellyfin server. Skipped unless JELLYFIN_URL is set, and kept out of `bun run test` (it mocks core modules for
// the whole process): run it with `JELLYFIN_URL=http://127.0.0.1:8096 bun run test:real`.
// The server needs the user demo / demo-pass-123 (JELLYFIN_USER / JELLYFIN_PASSWORD) and the fixture music library the
// jellyfin-test container is built with (a song called "Folder Song", favourites empty).
import { beforeAll, describe, expect, mock, test } from 'bun:test';

const BASE = process.env.JELLYFIN_URL ?? '';
const USER = process.env.JELLYFIN_USER ?? 'demo';
const PASSWORD = process.env.JELLYFIN_PASSWORD ?? 'demo-pass-123';
const SRC = new URL('../../src/core', import.meta.url).pathname;
const disk = new Map<string, unknown>();
const kv = {
  getString: (k: string) => (typeof disk.get(k) === 'string' ? (disk.get(k) as string) : undefined),
  getNumber: (k: string) => (typeof disk.get(k) === 'number' ? (disk.get(k) as number) : undefined),
  getBoolean: (k: string) => (typeof disk.get(k) === 'boolean' ? (disk.get(k) as boolean) : undefined),
  set: (k: string, v: unknown) => void disk.set(k, v),
  remove: (k: string) => void disk.delete(k),
};
let auth: any = null;
const likes = new Map<string, number>();
const state: any = { serverUrl: BASE, accessToken: '', reportPlays: true, serverKind: 'jellyfin', jellyfin: null };
let jf: any;
let sync: any;
if (BASE) {
  mock.module(`${SRC}/settings`, () => ({
    getServerBase: () => BASE,
    getJellyfin: () => auth,
    getSubsonic: () => null,
    isBlednifyServer: () => false,
    kv,
    settingsStore: { getState: () => state, subscribe: () => () => {} },
  }));
  mock.module(`${SRC}/stream-quality`, () => ({ currentStreamKbps: () => null, currentDownloadKbps: () => null }));
  mock.module(`${SRC}/library`, () => ({
    fetchRemoteLikeTimes: async () => new Map(likes),
    fetchUnlikedIds: async () => new Set<string>(),
    applyServerLikes: async (add: { track: any; at: number }[], remove: string[]) => {
      for (const a of add) likes.set(a.track.id, a.at);
      for (const id of remove) likes.delete(id);
    },
  }));
  mock.module(`${SRC}/tracks`, () => ({ fromApiTrack: (t: any) => ({ ...t, key: `r:${t.id}`, origin: 'remote' }) }));
  jf = await import(`${SRC}/jellyfin.ts`);
  sync = await import(`${SRC}/jellyfin-sync.ts`);
}
let call: any;
let t: any;
const userData = async (id: string) => (await call('GET', `/Items?ids=${id}&userId=${auth.userId}`)).Items[0].UserData;

beforeAll(async () => {
  if (!BASE) return;
  auth = await jf.jellyfinLogin(BASE, USER, PASSWORD, 'jf-sync-check');
  call = jf.jellyfinClient(BASE, auth);
  const lib = await jf.jellyfinGet(BASE, auth, '/api/tracks?q=Folder%20Song&limit=1');
  t = { ...lib.items[0], origin: 'remote', key: `r:${lib.items[0].id}` };
});

describe.skipIf(!BASE)('plays against a real server', () => {
  let other: any;
  test('now playing shows up in /Sessions for this device, and Jellyfin counts the play at its start', async () => {
    other = (await jf.jellyfinGet(BASE, auth, '/api/tracks?sort=title&limit=1&offset=20')).items[0];
    const before = (await userData(t.id)).PlayCount as number;
    sync.reportNowPlaying(t);
    await Bun.sleep(500);
    const sessions: any[] = await call('GET', '/Sessions');
    expect(sessions.some((s) => s.NowPlayingItem?.Id === t.id && s.DeviceId === 'jf-sync-check')).toBe(true);
    expect((await userData(t.id)).PlayCount).toBe(before + 1);
  });

  test('a play whose start reached the server queues nothing (no double count)', async () => {
    const before = (await userData(t.id)).PlayCount as number;
    sync.reportPlayed(t);
    await Bun.sleep(400);
    expect((await userData(t.id)).PlayCount).toBe(before);
    expect(kv.getString('jellyfin.plays') ?? '[]').toBe('[]');
  });

  test('the next song stops the previous session and takes its place', async () => {
    sync.reportProgress(t, 15_000);
    sync.reportNowPlaying({ ...other, origin: 'remote', key: `r:${other.id}` });
    await Bun.sleep(600);
    const sessions: any[] = await call('GET', '/Sessions');
    // Earlier runs leave sessions with this device id behind: the live one is the most recently active.
    const mine = sessions.filter((s) => s.DeviceId === 'jf-sync-check').sort((x, y) => Date.parse(y.LastActivityDate) - Date.parse(x.LastActivityDate))[0];
    expect(mine.NowPlayingItem?.Id).toBe(other.id);
  });

  test('a play whose start did NOT reach the server (offline) is queued, then marked played with its time', async () => {
    const real = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new TypeError('Network request failed');
    }) as typeof fetch;
    const song = { ...t, id: other.id, key: `r:${other.id}`, durationMs: other.durationMs };
    sync.reportNowPlaying(song); // start can't be delivered
    await Bun.sleep(50);
    sync.reportPlayed(song); // counts as played; queued (and the flush fails: still offline)
    await Bun.sleep(100);
    globalThis.fetch = real;
    const queued = JSON.parse(kv.getString('jellyfin.plays')!);
    expect(queued.length).toBe(1);
    expect(queued[0].id).toBe(other.id);
    const playedAt = queued[0].t as number;
    const before = (await userData(other.id)).PlayCount as number;
    await sync.flushPlays();
    const ud = await userData(other.id);
    expect(ud.PlayCount).toBe(before + 1);
    expect(Math.abs(Date.parse(ud.LastPlayedDate) - playedAt)).toBeLessThan(2000);
    expect(JSON.parse(kv.getString('jellyfin.plays')!)).toEqual([]);
  });

  test('the switch off sends nothing and queues nothing', async () => {
    state.reportPlays = false;
    const before = (await userData(t.id)).PlayCount as number;
    sync.reportNowPlaying(t);
    sync.reportPlayed(t);
    await Bun.sleep(400);
    expect((await userData(t.id)).PlayCount).toBe(before);
    expect(kv.getString('jellyfin.plays')).toBe('[]');
    state.reportPlays = true;
  });

  test('a server error keeps the play queued until the server answers', async () => {
    const real = globalThis.fetch;
    globalThis.fetch = (async () => new Response('boom', { status: 503 })) as typeof fetch;
    sync.reportNowPlaying(t); // 503: not started
    await Bun.sleep(50);
    sync.reportPlayed(t);
    await Bun.sleep(100);
    globalThis.fetch = real;
    expect(JSON.parse(kv.getString('jellyfin.plays')!).length).toBe(1);
    await sync.flushPlays();
    expect(JSON.parse(kv.getString('jellyfin.plays')!)).toEqual([]);
  });
});

describe.skipIf(!BASE)('favourites against a real server', () => {
  test('first sync: a like made here goes to Jellyfin, and a favourite made there comes here', async () => {
    const other = (await jf.jellyfinGet(BASE, auth, '/api/tracks?sort=title&limit=2&offset=5')).items.map((x: any) => x.id) as string[];
    // clean slate
    for (const f of await jf.fetchFavourites(call, `${BASE}|${auth.userId}`, auth.userId)) await jf.setFavourite(call, auth.userId, f.Id, false);
    disk.delete('jellyfin.stars');
    likes.clear();
    likes.set(t.id, Date.now()); // liked on the phone
    await jf.setFavourite(call, auth.userId, other[0], true); // favourited on the server
    await sync.syncFavourites();
    const favs = (await jf.fetchFavourites(call, `${BASE}|${auth.userId}`, auth.userId)).map((i: any) => i.Id);
    expect(new Set(favs)).toEqual(new Set([t.id, other[0]]));
    expect(new Set(likes.keys())).toEqual(new Set([t.id, other[0]]));
    // later: unliked here → un-favourited there; un-favourited there → unliked here
    likes.delete(t.id);
    await jf.setFavourite(call, auth.userId, other[0], false);
    await sync.syncFavourites();
    expect((await jf.fetchFavourites(call, `${BASE}|${auth.userId}`, auth.userId)).length).toBe(0);
    expect(likes.size).toBe(0);
  });

  test('a like with an id the server does not have is refused quietly; another server\'s id is never sent', async () => {
    disk.delete('jellyfin.stars'); // as on a first sync with this server: nothing is removed
    likes.set('f'.repeat(32), Date.now());
    likes.set('ea206178636729ac', Date.now());
    await sync.syncFavourites();
    expect((await jf.fetchFavourites(call, `${BASE}|${auth.userId}`, auth.userId)).length).toBe(0);
    expect(likes.has('f'.repeat(32))).toBe(true);
    expect(likes.has('ea206178636729ac')).toBe(true);
    // Later syncs treat what the server never took as gone there.
    await sync.syncFavourites();
    expect(likes.has('f'.repeat(32))).toBe(false);
    expect(likes.has('ea206178636729ac')).toBe(true); // not Jellyfin's to judge
  });
});
