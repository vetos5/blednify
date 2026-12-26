import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { createHash, createHmac } from 'node:crypto';

import { hexBytes, hmacSha256Hex } from '../src/core/hmac-pure';
import {
  challengeMessage,
  homeAllowed,
  homeBase,
  homeProblem,
  isSubsonicPing,
  needsConfirmation,
  parseRoute,
  probeIdentity,
  routedUrl,
  type HomeRoute,
} from '../src/core/server-route-pure';

const main = 'https://music.example';
const https = 'https://music.home.example:8443/music';
const lan = 'http://192.168.1.10:8787';
const identity = '123456789abcdef0123456789abcdef0';
const other = 'f23456789abcdef0123456789abcdef0';
const key = 'ab'.repeat(32);

const sha256 = async (data: Uint8Array) => new Uint8Array(createHash('sha256').update(data).digest()).buffer;
const proofOf = (k: string, nonce: string, host: string) =>
  createHmac('sha256', Buffer.from(k, 'hex')).update(`blednify-home-v1|${nonce}|${host}`).digest('hex');

describe('rules', () => {
  test('a home address is https anywhere, or http only on a private host, without credentials or parameters', () => {
    expect(homeBase('192.168.1.10:8787')).toBe(lan);
    expect(homeBase('http://NAS.local/music/')).toBe('http://nas.local/music');
    expect(homeBase('http://nas.lan')).toBe('http://nas.lan');
    expect(homeBase(https)).toBe(https);
    for (const bad of ['http://music.example', 'http://8.8.8.8', 'http://192.168.1.1.evil.com', 'http://u:p@192.168.0.1', lan + '?token=1', lan + '#x', 'ftp://nas.local', '']) {
      expect(homeBase(bad)).toBeNull();
    }
  });

  test('any saved main address works, and the home one must differ', () => {
    for (const m of [main, 'http://music.example', 'http://192.168.1.2']) expect(homeProblem(m, lan)).toBeNull();
    expect(homeProblem(main, main + '/')).toContain('same');
    expect(homeProblem(lan, lan)).toContain('same');
    expect(homeProblem(main, 'http://music.example')).toContain('home network');
  });

  test('only an unprovable http address needs a confirmation', () => {
    expect(needsConfirmation('subsonic', lan)).toBe(true);
    expect(needsConfirmation('jellyfin', lan)).toBe(true);
    expect(needsConfirmation('blednify', lan)).toBe(false);
    expect(needsConfirmation('subsonic', https)).toBe(false);
  });

  test('an unprovable http address is used only on Wi-Fi or wired', () => {
    const route = (home: string, kind: HomeRoute['kind'], check: HomeRoute['check']): HomeRoute => ({ main, home, kind, check, identity: '' });
    for (const r of [route(lan, 'subsonic', 'ping'), route(lan, 'jellyfin', 'instance'), route(lan, 'subsonic', 'instance')]) {
      expect(homeAllowed(r, 'wifi')).toBe(true);
      expect(homeAllowed(r, 'cellular')).toBe(false);
      expect(homeAllowed(r, 'unknown')).toBe(false);
    }
    expect(homeAllowed(route(lan, 'blednify', 'challenge'), 'unknown')).toBe(true);
    expect(homeAllowed(route(https, 'subsonic', 'ping'), 'cellular')).toBe(true);
    // A stored route that skipped the challenge is never used for Blednify over http.
    expect(homeAllowed(route(lan, 'blednify', 'instance'), 'wifi')).toBe(false);
    expect(homeAllowed(route('http://music.example', 'blednify', 'challenge'), 'wifi')).toBe(false);
  });

  test('what a server says about itself', () => {
    expect(probeIdentity('blednify', { ok: true, name: 'blednify' })).toBeNull();
    expect(probeIdentity('jellyfin', { ProductName: 'Jellyfin Server', Id: identity })).toBe(identity);
    expect(probeIdentity('jellyfin', { ProductName: 'Different server', Id: identity })).toBeNull();
    expect(probeIdentity('subsonic', { instanceId: identity })).toBe(identity);
    expect(isSubsonicPing({ 'subsonic-response': { status: 'failed', error: { code: 10 } } })).toBe(true);
    expect(isSubsonicPing({ status: 'ok' })).toBe(false);
    expect(isSubsonicPing(null)).toBe(false);
  });

  test('a stored route is read back only when whole', () => {
    const route: HomeRoute = { main, home: lan, kind: 'blednify', check: 'challenge', identity: '' };
    expect(parseRoute(JSON.stringify(route))).toEqual(route);
    for (const bad of [undefined, '{', '{}', JSON.stringify({ ...route, home: 'http://music.example' }), JSON.stringify({ ...route, check: 'instance' })]) {
      expect(parseRoute(bad)).toBeNull();
    }
  });

  test('routing keeps paths and signatures, so the canonical key is recovered unchanged', () => {
    for (const path of ['/api/tracks/1/artwork?size=120', '/rest/stream.view?id=1&u=me&t=123&s=456', '/Audio/1/stream?api_key=test']) {
      expect(routedUrl(main + path, main, lan)).toBe(lan + path);
      expect(routedUrl(lan + path, lan, main)).toBe(main + path);
      expect(routedUrl(main + path, main, '')).toBe(main + path);
    }
    expect(routedUrl(main + '.example/stream', main, lan)).toBe(main + '.example/stream');
    expect(routedUrl(lan + '0/stream', lan, main)).toBe(lan + '0/stream');
  });

  test('the HMAC matches the server’s', async () => {
    for (const message of ['', 'x', 'blednify-home-v1|abc|192.168.1.10:8787', 'я'.repeat(100)]) {
      expect(await hmacSha256Hex(sha256, hexBytes(key), message)).toBe(createHmac('sha256', Buffer.from(key, 'hex')).update(message).digest('hex'));
    }
    expect(challengeMessage('n', 'http://NAS.local:80/music')).toBe('blednify-home-v1|n|nas.local');
    expect(challengeMessage('n', lan)).toBe('blednify-home-v1|n|192.168.1.10:8787');
  });
});

describe('transport', () => {
  type Reply = { status?: number; body: unknown };
  const requests: { url: string; init?: RequestInit }[] = [];
  let server: (url: URL) => Reply | null = () => null;

  mock.module('expo/fetch', () => ({
    fetch: async (url: string, init?: RequestInit) => {
      requests.push({ url, init });
      const reply = server(new URL(url));
      if (!reply) throw new TypeError('Network request failed');
      const status = reply.status ?? 200;
      return { ok: status < 300, status, url, json: async () => reply.body };
    },
  }));

  let t: typeof import('../src/core/server-route');
  beforeAll(async () => {
    t = await import('../src/core/server-route');
  });
  afterAll(() => t.configureServerRoute(main, null));

  /** A Blednify server holding `held`; `host` is what it believes it was called by. */
  const blednify =
    (held: string, host?: string) =>
    (url: URL): Reply | null => {
      if (url.pathname === '/api/home-key') return { body: { key } };
      if (url.pathname === '/.well-known/blednify-instance') return { body: { instanceId: identity } };
      if (url.pathname === '/.well-known/blednify-home') return { body: { proof: proofOf(held, url.searchParams.get('nonce')!, host ?? url.host) } };
      return { body: {} };
    };

  const uncredentialled = (init?: RequestInit) => {
    expect(init?.credentials).toBe('omit');
    expect(init?.redirect).toBe('error');
    expect(new Headers(init?.headers).has('Authorization')).toBe(false);
  };

  test('Blednify over http: the key comes from the main address, home must sign a fresh nonce', async () => {
    server = blednify(key);
    requests.length = 0;
    const verified = await t.verifyHomeRoute(main, lan, 'blednify', 'secret-token');
    expect(verified).toEqual({ route: { main, home: lan, kind: 'blednify', check: 'challenge', identity: '' }, key });
    expect(requests[0]!.url).toBe(main + '/api/home-key');
    expect(new Headers(requests[0]!.init?.headers).get('Authorization')).toBe('Bearer secret-token');
    for (const r of requests.slice(1)) uncredentialled(r.init);

    requests.length = 0;
    await t.configureServerRoute(main, verified.route, verified.key);
    expect(t.serverRequestUrl(main + '/api/tracks')).toBe(lan + '/api/tracks');
    expect(t.canonicalServerUrl(lan + '/cover')).toBe(main + '/cover');
    await t.recheckServerRoute();
    const nonces = requests.map((r) => new URL(r.url).searchParams.get('nonce'));
    expect(nonces).toHaveLength(2);
    expect(nonces[0]).not.toBe(nonces[1]);
    for (const r of requests) uncredentialled(r.init);
  });

  test('a wrong key, a replayed answer and a wrong host all leave the main address in use', async () => {
    const route: HomeRoute = { main, home: lan, kind: 'blednify', check: 'challenge', identity: '' };
    let replayed: Reply | null = null;
    server = (url) => (replayed ??= blednify(key)(url));
    await t.configureServerRoute(main, route, key);
    expect(t.serverRequestUrl(main)).toBe(lan);
    await t.recheckServerRoute(); // the same answer again, for another nonce
    expect(t.serverRequestUrl(main)).toBe(main);
    for (const impostor of [blednify('cd'.repeat(32)), blednify(key, 'music.example'), () => ({ body: { instanceId: identity } }), () => null]) {
      server = impostor;
      await t.recheckServerRoute();
      expect(t.serverRequestUrl(main)).toBe(main);
    }
  });

  test('a home that cannot prove itself is refused when saving', async () => {
    server = (url) => (url.host === 'music.example' ? blednify(key)(url) : blednify('cd'.repeat(32))(url));
    await expect(t.verifyHomeRoute(main, lan, 'blednify')).rejects.toThrow('didn’t prove');
    server = () => ({ status: 404, body: {} });
    await expect(t.verifyHomeRoute(main, lan, 'blednify')).rejects.toThrow('Update your Blednify server');
  });

  test('Jellyfin needs the same ID; Subsonic without one only a ping, without credentials', async () => {
    server = (url) => ({ body: { ProductName: 'Jellyfin Server', Id: url.host === 'music.example' ? identity : other } });
    await expect(t.verifyHomeRoute(main, lan, 'jellyfin')).rejects.toThrow('same Jellyfin');
    server = () => ({ body: { ProductName: 'Jellyfin Server', Id: identity } });
    expect((await t.verifyHomeRoute(main, lan, 'jellyfin')).route).toMatchObject({ check: 'instance', identity });

    requests.length = 0;
    server = (url) => (url.pathname.startsWith('/rest/') ? { body: { 'subsonic-response': { status: 'failed' } } } : { status: 404, body: null });
    const verified = await t.verifyHomeRoute(main, lan, 'subsonic');
    expect(verified.route.check).toBe('ping');
    for (const r of requests) {
      uncredentialled(r.init);
      expect(new URL(r.url).searchParams.has('u')).toBe(false);
    }
    t.setRouteNetwork('cellular');
    requests.length = 0;
    await t.configureServerRoute(main, verified.route);
    expect(t.serverRequestUrl(main)).toBe(main);
    expect(requests).toEqual([]);
    t.setRouteNetwork('wifi');
    await t.recheckServerRoute();
    expect(t.serverRequestUrl(main)).toBe(lan);
  });

  test('revoked at once on a network change, kept during a quiet check, dropped after a failed request', async () => {
    server = blednify(key);
    await t.configureServerRoute(main, { main, home: lan, kind: 'blednify', check: 'challenge', identity: '' }, key);
    const quiet = t.recheckServerRoute({ keep: true });
    expect(t.serverRequestUrl(main)).toBe(lan);
    await quiet;
    const changed = t.recheckServerRoute();
    expect(t.serverRequestUrl(main)).toBe(main);
    await changed;
    await t.serverConnectionFailed(lan + '/api/tracks');
    expect(t.serverRequestUrl(main)).toBe(main);
    // The main address failing too lets home prove itself again.
    await t.serverConnectionFailed(main + '/api/tracks');
    expect(t.serverRequestUrl(main)).toBe(lan);
  });
});
