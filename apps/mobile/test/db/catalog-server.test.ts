// Probing a server address before it is saved (core/catalog.ts testServer, blednifyReachable): a Blednify server with or
// without a token, a Subsonic one with or without a login, and the ways it can fail. A fake fetch plays the server.
import { beforeEach, describe, expect, mock, test } from 'bun:test';

import { normalizeServerUrl } from '../../src/core/hosts';
import { sharedDb } from './sqlite-adapter';

// catalog.ts reaches core/library -> core/db and core/paths. Mock their native modules here so this file also runs
// on its own (CI ran it first and loaded the real expo-sqlite / expo-file-system).
mock.module('expo-sqlite', () => ({ openDatabaseAsync: async () => sharedDb }));
mock.module('../../src/core/paths', () => ({
  absUri: (rel: string | null) => (rel ? `file:///docs/${rel}` : null),
  relUri: (abs: string | null) => (abs ? abs.replace('file:///docs/', '') : null),
  deleteQuietly: () => {},
  DIRS: {},
  docUri: () => '',
  ensureDir: () => {},
  fileAt: () => ({}),
}));

mock.module('expo-network', () => ({
  addNetworkStateListener: () => ({ remove: () => {} }),
  getNetworkStateAsync: async () => ({ isConnected: true }),
  NetworkStateType: {},
}));
mock.module('../../src/core/settings', () => ({
  getServerBase: () => '',
  getSubsonic: () => null,
  getJellyfin: () => null,
  isBlednifyServer: () => true,
  remoteUserOf: () => '',
  getJellyfinDeviceId: () => 'test-device',
  useServerBase: () => '',
  normalizeServerUrl,
  settingsStore: { getState: () => ({ serverUrl: '', accessToken: '', serverKind: 'blednify' }), subscribe: () => () => {} },
  kv: { getString: () => undefined, set: () => {}, remove: () => {} },
}));

const C = await import('../../src/core/catalog');

type Handler = (url: URL, init: { headers?: Record<string, string> }) => Response | Promise<Response>;
let handler: Handler = () => new Response('', { status: 404 });
const seen: { url: string; headers: Record<string, string> }[] = [];
globalThis.fetch = (async (url: string, init: { headers?: Record<string, string> } = {}) => {
  seen.push({ url, headers: init.headers ?? {} });
  return handler(new URL(url), init);
}) as unknown as typeof fetch;

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } });
const subsonic = (over: Record<string, unknown> = {}) => json({ 'subsonic-response': { status: 'ok', version: '1.16.1', type: 'navidrome', ...over } });
const subsonicError = (code: number, message: string) => json({ 'subsonic-response': { status: 'failed', version: '1.16.1', error: { code, message } } });

beforeEach(() => {
  seen.length = 0;
  handler = () => new Response('', { status: 404 });
});

describe('a Blednify server', () => {
  const health = (over: Record<string, unknown> = {}) => ({ ok: true, name: 'blednify', version: '1', trackCount: 221, authRequired: false, ...over });

  test('answers its health check: ok, with the song count', async () => {
    handler = (u) => (u.pathname === '/api/health' ? json(health()) : new Response('', { status: 404 }));
    expect(await C.testServer('music.example.com')).toEqual({ ok: true, kind: 'blednify', trackCount: 221, authRequired: false });
    expect(seen[0]!.url).toBe('https://music.example.com/api/health');
  });

  test('a server that needs a token says so until one is given, then the token travels as a bearer header', async () => {
    handler = (u, init) => {
      if (u.pathname !== '/api/health') return new Response('', { status: 404 });
      if (init.headers?.Authorization === 'Bearer secret') return json(health({ authRequired: true }));
      return json(health({ authRequired: true, trackCount: undefined }));
    };
    expect(await C.testServer('https://music.example.com')).toEqual({ ok: false, kind: 'blednify', authRequired: true, error: 'This server needs an access token' });
    expect(await C.testServer('https://music.example.com', '  secret ')).toMatchObject({ ok: true, kind: 'blednify', authRequired: true, trackCount: 221 });
  });

  test('a rejected token (401) is reported as that, not as an unreachable server', async () => {
    handler = () => new Response('', { status: 401 });
    expect(await C.testServer('https://music.example.com', 'nope')).toEqual({ ok: false, kind: 'blednify', error: 'Access token was rejected' });
  });

  test('blednifyReachable is true only for a Blednify health answer', async () => {
    handler = () => json(health());
    expect(await C.blednifyReachable('demo.example.com')).toBe(true);
    handler = () => json({ ok: true, name: 'something-else' });
    expect(await C.blednifyReachable('demo.example.com')).toBe(false);
    handler = () => {
      throw new TypeError('Network request failed');
    };
    expect(await C.blednifyReachable('demo.example.com')).toBe(false);
  });
});

describe('a Subsonic server (Navidrome)', () => {
  const server = (password = 'pw') => (u: URL) => {
    if (u.pathname === '/api/health') return new Response('', { status: 404 });
    if (u.searchParams.get('u') !== 'demo') return subsonicError(40, 'Wrong username or password');
    // md5(password + salt) is what the app sends as `t`.
    const expected = new Bun.CryptoHasher('md5').update(password + u.searchParams.get('s')).digest('hex');
    if (u.searchParams.get('t') !== expected) return subsonicError(40, 'Wrong username or password');
    return u.pathname === '/rest/getScanStatus.view' ? subsonic({ scanStatus: { scanning: false, count: 4321 } }) : subsonic();
  };

  test('without a login it is recognised and asks for one', async () => {
    handler = (u) => (u.pathname.startsWith('/rest/') ? subsonicError(10, 'Required parameter is missing') : new Response('', { status: 404 }));
    expect(await C.testServer('https://nd.example.com')).toMatchObject({ ok: false, kind: 'subsonic', needsLogin: true });
  });

  test('with the right login it is ok, and the salted token to save is returned (never the password)', async () => {
    handler = server('pw');
    const r = await C.testServer('https://nd.example.com', '', { user: ' demo ', password: 'pw' });
    expect(r).toMatchObject({ ok: true, kind: 'subsonic', flavor: 'navidrome', trackCount: 4321 });
    expect(r.subsonic).toMatchObject({ user: 'demo' });
    expect(r.subsonic!.s).toMatch(/^[0-9a-f]{16}$/);
    expect(r.subsonic!.t).toBe(new Bun.CryptoHasher('md5').update('pw' + r.subsonic!.s).digest('hex'));
    expect(JSON.stringify(r)).not.toContain('"pw"');
  });

  test('with a wrong password it stays on the login with the server’s reason', async () => {
    handler = server('pw');
    const r = await C.testServer('https://nd.example.com', '', { user: 'demo', password: 'wrong' });
    expect(r).toMatchObject({ ok: false, kind: 'subsonic', needsLogin: true });
    expect(r.error).toBeTruthy();
    expect(r.subsonic).toBeUndefined();
  });
});

describe('a Jellyfin server', () => {
  const UID = 'a'.repeat(32);
  const LIB = 'b'.repeat(32);
  type Opts = { password?: string; views?: unknown[]; songs?: number };
  const server = ({ password = 'pw', views = [{ Id: LIB, Name: 'Music', CollectionType: 'music' }], songs = 222 }: Opts = {}): Handler => (u, init) => {
    const method = (init as { method?: string }).method ?? 'GET';
    if (u.pathname === '/System/Info/Public') return json({ ProductName: 'Jellyfin Server', ServerName: 'home', Version: '10.10.3' });
    if (u.pathname === '/Users/AuthenticateByName' && method === 'POST') {
      const body = JSON.parse(String((init as { body?: string }).body)) as { Username: string; Pw: string };
      return body.Username === 'demo' && body.Pw === password ? json({ AccessToken: 'jf-token', User: { Id: UID, Name: 'demo' } }) : new Response('Error processing request.', { status: 401 });
    }
    if (u.pathname === '/UserViews') return json({ Items: views });
    if (u.pathname === '/Items') return json({ Items: [], TotalRecordCount: songs });
    return new Response('', { status: 404 });
  };
  const form = { user: ' demo ', password: 'pw', kind: 'jellyfin' as const };

  test('without a login it is recognised and asks for one (also from the Navidrome form)', async () => {
    handler = server();
    expect(await C.testServer('https://jf.example.com')).toMatchObject({ ok: false, kind: 'jellyfin', needsLogin: true, error: 'Jellyfin server found: enter your username and password' });
  });

  test('with the right login it is ok, and the access token to save is returned (never the password)', async () => {
    handler = server();
    const r = await C.testServer('https://jf.example.com', '', form);
    expect(r).toMatchObject({ ok: true, kind: 'jellyfin', flavor: 'jellyfin', trackCount: 222 });
    expect(r.jellyfin).toEqual({ user: 'demo', token: 'jf-token', userId: UID, deviceId: 'test-device' });
    expect(JSON.stringify(r)).not.toContain('"pw"');
    // The sign-in carries the MediaBrowser header with this install's device id.
    const login = seen.find((x) => x.url.endsWith('/Users/AuthenticateByName'))!;
    expect(login.headers.Authorization).toContain('MediaBrowser Client="Blednify"');
    expect(login.headers.Authorization).toContain('DeviceId="test-device"');
  });

  test('a wrong password stays on the login and says so', async () => {
    handler = server();
    const r = await C.testServer('https://jf.example.com', '', { ...form, password: 'nope' });
    expect(r).toMatchObject({ ok: false, kind: 'jellyfin', needsLogin: true, error: 'Wrong username or password' });
    expect(r.jellyfin).toBeUndefined();
  });

  test('a server with no music library says how to fix it', async () => {
    handler = server({ views: [{ Id: 'c'.repeat(32), Name: 'Movies', CollectionType: 'movies' }] });
    const r = await C.testServer('https://jf.example.com', '', form);
    expect(r).toMatchObject({ ok: false, kind: 'jellyfin', needsLogin: false });
    expect(r.error).toContain('no music library');
    expect(r.jellyfin).toBeUndefined();
  });

  test('a server that does not answer gives the connection error', async () => {
    handler = () => {
      throw new TypeError('Network request failed');
    };
    const r = await C.testServer('https://down.example.com', '', form);
    expect(r.ok).toBe(false);
    expect(r.error).toBeTruthy();
    expect(r.error).not.toContain('Not a');
  });

  test('a Blednify server found from the Jellyfin form is still recognised', async () => {
    handler = (u) => (u.pathname === '/api/health' ? json({ ok: true, name: 'blednify', version: '1', trackCount: 5 }) : new Response('', { status: 404 }));
    expect(await C.testServer('https://music.example.com', '', form)).toMatchObject({ ok: true, kind: 'blednify', trackCount: 5 });
  });
});

describe('addresses that are not servers', () => {
  test('empty, or not http(s): refused before any request', async () => {
    expect(await C.testServer('   ')).toEqual({ ok: false, error: 'Enter a server URL' });
    expect(await C.testServer('ftp://music.example.com')).toMatchObject({ ok: false, error: expect.stringContaining('http') });
    expect(seen).toEqual([]);
  });

  test('a site that answers but is neither', async () => {
    handler = () => new Response('<html>hello</html>', { status: 200 });
    expect(await C.testServer('https://example.com')).toEqual({ ok: false, error: 'Not a Blednify, Navidrome or Jellyfin server' });
  });

  test('a server that does not answer at all gives the connection error, not "not a server"', async () => {
    handler = () => {
      throw new TypeError('Network request failed');
    };
    const r = await C.testServer('https://down.example.com');
    expect(r.ok).toBe(false);
    expect(r.error).not.toBe('Not a Blednify, Navidrome or Jellyfin server');
    expect(r.error).toBeTruthy();
  });
});
