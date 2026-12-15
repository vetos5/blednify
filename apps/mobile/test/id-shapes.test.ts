// The id-shape test (core/subsonic.ts `isSubsonicId`, core/cover-ids.ts) is a guess about other servers' ids. A Subsonic
// server that really uses 32 (or 16) hex digits must not lose its stars, lookups and covers to it: its own answers
// overrule the guess (core/id-shapes.ts). Fixture: such a server, a stock Navidrome page, and a page that is mixed.
import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';

const BASE = 'https://music.example.com';
const SUB = { user: 'demo', t: 'hash', s: 'salt' };
let subsonic: typeof SUB | null = SUB;
let base = BASE;
const store = new Map<string, string>();

const installMocks = () =>
  mock.module('../src/core/settings', () => ({
    getServerBase: () => base,
    getSubsonic: () => subsonic,
    getJellyfin: () => null,
    isBlednifyServer: () => !subsonic,
    remoteUserOf: () => '',
    getJellyfinDeviceId: () => 'test-device',
    useServerBase: () => base,
    normalizeServerUrl: (u: string) => u,
    settingsStore: { getState: () => ({ serverUrl: base, accessToken: '', serverKind: subsonic ? 'subsonic' : 'blednify' }), subscribe: () => () => {} },
    kv: { getString: (k: string) => store.get(k), getNumber: () => undefined, set: (k: string, v: unknown) => void store.set(k, String(v)), remove: (k: string) => void store.delete(k) },
  }));
installMocks();

const { trackArtworkUrl } = await import('../src/core/api');
const { coverIdFits } = await import('../src/core/cover-ids');
const { startIdShapes } = await import('../src/core/id-shapes');
const { isSubsonicId, subsonicGet, subsonicIds, mostlyForeignShaped } = await import('../src/core/subsonic');

const hex = (n: number, len: number) => n.toString(16).padStart(len, '0').repeat(Math.ceil(len / 2)).slice(0, len);
const hexIds = (len: number, count = 10) => Array.from({ length: count }, (_, i) => hex(i + 1, len));
const navidromeIds = Array.from({ length: 10 }, (_, i) => `Xk3vQ9mZpL2nR8tY5wB${String(i).padStart(3, '0')}`);

const realFetch = globalThis.fetch;
/** A Subsonic server whose search3 answers `ids` as songs. */
function serve(ids: string[]) {
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({ 'subsonic-response': { status: 'ok', version: '1.16.1', searchResult3: { song: ids.map((id) => ({ id, title: `Song ${id.slice(0, 3)}`, album: 'A', artist: 'B', duration: 100, size: 1000, contentType: 'audio/mpeg', suffix: 'mp3' })) } } }),
      { headers: { 'Content-Type': 'application/json' } },
    )) as unknown as typeof fetch;
}
const firstPage = () => subsonicGet(base, SUB, '/api/tracks?limit=50');

beforeEach(() => {
  installMocks();
  store.clear();
  subsonic = SUB;
  base = BASE;
  startIdShapes(() => {});
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe('a Subsonic server with 32-hex ids', () => {
  test('before it has said anything the guess stands: such ids are taken for Jellyfin\'s', () => {
    for (const id of hexIds(32)) {
      expect(isSubsonicId(id)).toBe(false);
      expect(trackArtworkUrl(BASE, id)).toBeNull();
    }
  });

  test('after its first page its ids count: stars, lookups and covers work again', async () => {
    const ids = hexIds(32);
    serve(ids);
    await firstPage();
    expect(ids.every(isSubsonicId)).toBe(true);
    expect(subsonicIds(ids)).toEqual(ids);
    expect(trackArtworkUrl(BASE, ids[0]!)).toContain('getCoverArt');
    expect(coverIdFits('subsonic', ids[0]!)).toBe(true);
  });

  test('16-hex ids (Blednify-shaped) are the same case', async () => {
    const ids = hexIds(16);
    serve(ids);
    await firstPage();
    expect(subsonicIds(ids)).toEqual(ids);
  });

  test('the verdict is kept per server: another address is judged afresh, and this one is remembered', async () => {
    serve(hexIds(32));
    await firstPage();
    expect(isSubsonicId(hex(1, 32))).toBe(true);
    base = 'https://other.example.com';
    expect(isSubsonicId(hex(1, 32))).toBe(false); // a different server: the guess again
    base = BASE;
    startIdShapes(() => {}); // a new launch
    expect(isSubsonicId(hex(1, 32))).toBe(true); // remembered, before any page was read
  });
});

describe('servers whose ids are not that shape', () => {
  test('a stock Navidrome page leaves the guess on', async () => {
    serve(navidromeIds);
    await firstPage();
    expect(isSubsonicId(hex(1, 32))).toBe(false);
    expect(isSubsonicId(hex(1, 16))).toBe(false);
    expect(navidromeIds.every(isSubsonicId)).toBe(true);
  });

  test('a page where only a minority has the shape does not turn it off', async () => {
    serve([...navidromeIds.slice(0, 7), ...hexIds(32, 3)]);
    await firstPage();
    expect(isSubsonicId(hex(1, 32))).toBe(false);
  });

  test('a tiny page is no evidence either way', () => {
    expect(mostlyForeignShaped(hexIds(32, 2))).toBe(false);
    expect(mostlyForeignShaped(hexIds(32, 3))).toBe(true);
    expect(mostlyForeignShaped([])).toBe(false);
  });
});
