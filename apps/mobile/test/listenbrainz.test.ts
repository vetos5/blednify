// ListenBrainz: request shapes and the offline queue (core/listenbrainz.ts), against a fake fetch.
import { describe, expect, test } from 'bun:test';

import {
  enqueue,
  flushQueue,
  LB_API,
  MAX_BATCH,
  MAX_QUEUE,
  parseAccount,
  parseQueue,
  queuedListen,
  rateLimitWait,
  submitBody,
  trackMetadata,
  validateToken,
  type LbFetch,
  type QueuedListen,
} from '../src/core/listenbrainz';

const song = { title: 'Song', artist: 'Artist', album: 'Album', durationMs: 215_400.4 };
const T0 = 1_765_000_000; // seconds

type Call = { url: string; method: string; headers: Record<string, string>; body: { listen_type: string; payload: { listened_at?: number; track_metadata: { track_name: string } }[] } | null };

/** A fetch that answers each call with `answer(call)` and records it. */
function fakeFetch(answer: (c: Call, n: number) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fn: LbFetch = async (url, init) => {
    const c: Call = { url, method: init.method, headers: init.headers, body: init.body ? JSON.parse(init.body) : null };
    calls.push(c);
    return answer(c, calls.length);
  };
  return { fn, calls };
}

const json = (status: number, body: unknown = {}, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

function memStore(q: QueuedListen[]) {
  const s = { q, read: () => [...s.q], write: (n: QueuedListen[]) => void (s.q = n) };
  return s;
}

const listen = (i: number, name = `t${i}`): QueuedListen => ({
  id: `id${i}`,
  listened_at: T0 + i,
  track_metadata: trackMetadata({ ...song, title: name }, '1.2.3')!,
});
const many = (n: number) => Array.from({ length: n }, (_, i) => listen(i));

describe('trackMetadata', () => {
  test('builds the documented fields', () => {
    expect(trackMetadata(song, '1.2.3')).toEqual({
      artist_name: 'Artist',
      track_name: 'Song',
      release_name: 'Album',
      additional_info: { duration_ms: 215_400, media_player: 'Blednify', submission_client: 'Blednify', submission_client_version: '1.2.3' },
    });
  });

  test('leaves out what is unknown', () => {
    expect(trackMetadata({ title: ' A  song ', artist: 'X', album: 'Unknown Album', durationMs: 0 }, null)).toEqual({
      artist_name: 'X',
      track_name: 'A song',
      additional_info: { media_player: 'Blednify', submission_client: 'Blednify' },
    });
  });

  test('no artist or title: not a listen', () => {
    expect(trackMetadata({ ...song, artist: 'Unknown Artist' }, null)).toBeNull();
    expect(trackMetadata({ ...song, title: '  ' }, null)).toBeNull();
  });

  test('oversized metadata is refused before the API would', () => {
    expect(trackMetadata({ ...song, title: 'x'.repeat(20_000) }, null)).toBeNull();
  });
});

describe('submitBody', () => {
  const meta = trackMetadata(song, '1')!;
  test('playing_now has no timestamp', () => {
    expect(submitBody('playing_now', [{ listened_at: T0, track_metadata: meta }])).toEqual({
      listen_type: 'playing_now',
      payload: [{ track_metadata: meta }],
    });
  });
  test('single and import carry listened_at in seconds; queue ids stay local', () => {
    const body = submitBody('import', [listen(1), listen(2)]);
    expect(body.listen_type).toBe('import');
    expect(body.payload.map((p) => Object.keys(p).sort())).toEqual([
      ['listened_at', 'track_metadata'],
      ['listened_at', 'track_metadata'],
    ]);
    expect(body.payload[0]!.listened_at).toBe(T0 + 1);
  });
});

describe('enqueue', () => {
  test('caps the queue, dropping the oldest', () => {
    const q = enqueue(many(MAX_QUEUE), listen(MAX_QUEUE));
    expect(q).toHaveLength(MAX_QUEUE);
    expect(q[0]!.id).toBe('id1');
    expect(q.at(-1)!.id).toBe(`id${MAX_QUEUE}`);
  });
  test('skips listens from before the API minimum (a bad clock)', () => {
    expect(enqueue([], { ...listen(0), listened_at: 1000 })).toEqual([]);
  });
});

describe('validateToken', () => {
  test('sends the token header to /1/validate-token and reads user_name', async () => {
    const f = fakeFetch(() => json(200, { code: 200, message: 'Token valid.', valid: true, user_name: 'rob' }));
    expect(await validateToken(' tok ', f.fn, { 'User-Agent': 'Blednify/1' })).toEqual({ valid: true, user: 'rob' });
    expect(f.calls[0]).toMatchObject({ url: `${LB_API}/1/validate-token`, method: 'GET', headers: { Authorization: 'Token tok', 'User-Agent': 'Blednify/1' } });
  });
  test('invalid token (200 with valid:false, or 401)', async () => {
    expect(await validateToken('x', fakeFetch(() => json(200, { code: 200, message: 'Token invalid.', valid: false })).fn)).toEqual({ valid: false });
    expect(await validateToken('x', fakeFetch(() => json(401, { code: 401 })).fn)).toEqual({ valid: false });
  });
  test('server trouble throws instead of calling the token bad', async () => {
    await expect(validateToken('x', fakeFetch(() => json(503)).fn)).rejects.toThrow();
  });
});

describe('rateLimitWait', () => {
  test('429 waits for Reset-In, or a default when the header is hidden', () => {
    expect(rateLimitWait(json(429, {}, { 'X-RateLimit-Reset-In': '7' }))).toBe(7);
    expect(rateLimitWait(json(429))).toBe(60);
  });
  test('no requests left in the window: wait; otherwise none', () => {
    expect(rateLimitWait(json(200, {}, { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset-In': '3' }))).toBe(3);
    expect(rateLimitWait(json(200, {}, { 'X-RateLimit-Remaining': '5', 'X-RateLimit-Reset-In': '3' }))).toBe(0);
  });
});

describe('flushQueue', () => {
  const deps = (store: ReturnType<typeof memStore>, fetch: LbFetch, extra: Partial<Parameters<typeof flushQueue>[0]> = {}) => ({
    token: 'tok',
    store,
    fetch,
    now: () => T0 * 1000,
    blockedUntil: 0,
    ...extra,
  });

  test('one listen goes as `single` with the token and JSON body', async () => {
    const store = memStore([listen(1)]);
    const f = fakeFetch(() => json(200, { status: 'ok' }));
    const r = await flushQueue(deps(store, f.fn));
    expect(r).toMatchObject({ sent: 1, dropped: 0, stopped: null });
    expect(store.q).toEqual([]);
    expect(f.calls[0]).toMatchObject({
      url: `${LB_API}/1/submit-listens`,
      method: 'POST',
      headers: { Authorization: 'Token tok', 'Content-Type': 'application/json' },
      body: { listen_type: 'single', payload: [{ listened_at: T0 + 1 }] },
    });
  });

  test('stops between requests once the account is switched or off', async () => {
    const store = memStore(many(250));
    const f = fakeFetch(() => json(200));
    const r = await flushQueue(deps(store, f.fn, { stillActive: () => f.calls.length < 1 }));
    expect(f.calls.length).toBe(1);
    expect(r).toMatchObject({ sent: MAX_BATCH, stopped: 'inactive' });
    expect(store.q.length).toBe(250 - MAX_BATCH);
  });

  test('a backlog goes as `import` in batches of MAX_BATCH, oldest first', async () => {
    const store = memStore(many(250));
    const f = fakeFetch(() => json(200));
    const r = await flushQueue(deps(store, f.fn));
    expect(r.sent).toBe(250);
    expect(f.calls.map((c) => [c.body!.listen_type, c.body!.payload.length])).toEqual([
      ['import', MAX_BATCH],
      ['import', MAX_BATCH],
      ['import', 50],
    ]);
    expect(f.calls[0]!.body!.payload[0]!.listened_at).toBe(T0);
    expect(store.q).toEqual([]);
  });

  test('network error or 5xx: stops and keeps everything', async () => {
    for (const fail of [() => Promise.reject(new TypeError('Network request failed')), () => json(502)]) {
      const store = memStore(many(3));
      const r = await flushQueue(deps(store, fakeFetch(fail as () => Promise<Response>).fn));
      expect(r.sent).toBe(0);
      expect(r.stopped).toMatch(/unreachable|server-error/);
      expect(store.q).toHaveLength(3);
    }
  });

  test('401: the token was revoked, nothing is dropped', async () => {
    const store = memStore(many(2));
    const r = await flushQueue(deps(store, fakeFetch(() => json(401)).fn));
    expect(r.stopped).toBe('unauthorized');
    expect(store.q).toHaveLength(2);
  });

  test('400 finds and drops only the listen the API refuses', async () => {
    const store = memStore(many(10));
    const bad = 't6';
    const f = fakeFetch((c) => (c.body!.payload.some((p) => p.track_metadata.track_name === bad) ? json(400, { error: 'bad' }) : json(200)));
    const r = await flushQueue(deps(store, f.fn));
    expect(r).toMatchObject({ sent: 9, dropped: 1, stopped: null });
    expect(store.q).toEqual([]);
    const accepted = f.calls.filter((c) => !c.body!.payload.some((p) => p.track_metadata.track_name === bad));
    expect(accepted.flatMap((c) => c.body!.payload.map((p) => p.track_metadata.track_name)).sort()).toEqual(
      many(10).map((l) => l.track_metadata.track_name).filter((n) => n !== bad).sort(),
    );
  });

  test('429 backs off for Reset-In and keeps the queue; nothing is sent before then', async () => {
    const store = memStore(many(2));
    const r = await flushQueue(deps(store, fakeFetch(() => json(429, {}, { 'X-RateLimit-Reset-In': '30' })).fn));
    expect(r).toMatchObject({ sent: 0, stopped: 'rate-limited', blockedUntil: T0 * 1000 + 30_000 });
    expect(store.q).toHaveLength(2);

    const f = fakeFetch(() => json(200));
    const blocked = await flushQueue(deps(store, f.fn, { blockedUntil: r.blockedUntil, now: () => T0 * 1000 + 10_000 }));
    expect(blocked.stopped).toBe('rate-limited');
    expect(f.calls).toHaveLength(0);

    const later = await flushQueue(deps(store, f.fn, { blockedUntil: r.blockedUntil, now: () => T0 * 1000 + 31_000 }));
    expect(later.sent).toBe(2);
  });

  test('last request of the window: what was sent is removed, the rest waits', async () => {
    const store = memStore(many(150));
    const f = fakeFetch(() => json(200, {}, { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset-In': '4' }));
    const r = await flushQueue(deps(store, f.fn));
    expect(r).toMatchObject({ sent: MAX_BATCH, stopped: 'rate-limited', blockedUntil: T0 * 1000 + 4000 });
    expect(f.calls).toHaveLength(1);
    expect(store.q).toHaveLength(50);
  });

  test('listens queued while a request is in flight are kept', async () => {
    const store = memStore([listen(1)]);
    const f = fakeFetch((_, n) => {
      if (n === 1) store.q = [...store.q, listen(2)];
      return json(200);
    });
    const r = await flushQueue(deps(store, f.fn));
    // listen 2 arrived during the first request and went out right after it.
    expect(r.sent).toBe(2);
    expect(f.calls.map((c) => c.body!.payload.map((p) => p.listened_at))).toEqual([[T0 + 1], [T0 + 2]]);
  });
});

describe('saved account and queue (what listenbrainz-sync.ts reads back)', () => {
  test('an account needs both token and user; anything else is signed out, not a crash', () => {
    expect(parseAccount(JSON.stringify({ token: 't', user: 'me' }))).toEqual({ token: 't', user: 'me' });
    expect(parseAccount(JSON.stringify({ token: 't', user: 'me', extra: 1 }))).toEqual({ token: 't', user: 'me' });
    for (const bad of [null, undefined, '', 'null', '{', '[]', JSON.stringify({ token: 't' }), JSON.stringify({ user: 'me' }), JSON.stringify({ token: '', user: 'me' })])
      expect(parseAccount(bad)).toBeNull();
  });

  test('a queue is read back as stored; damaged storage is an empty queue', () => {
    const q = many(2);
    expect(parseQueue(JSON.stringify(q))).toEqual(q);
    for (const bad of [null, undefined, '', '{', '{"a":1}', 'null', '5']) expect(parseQueue(bad)).toEqual([]);
  });
});

describe('queuedListen', () => {
  const meta = trackMetadata(song, '1.2.3')!;
  test('uses the start time the player announced, in whole seconds', () => {
    const l = queuedListen(meta, T0 * 1000 + 999, T0 * 1000 + 200_000, 0.5);
    expect(l.listened_at).toBe(T0);
    expect(l.track_metadata).toBe(meta);
  });

  test('without a start (another song was announced) the listen is dated now', () => {
    expect(queuedListen(meta, null, (T0 + 50) * 1000, 0.5).listened_at).toBe(T0 + 50);
  });

  test('ids differ between plays of the same song, and are the same for the same inputs', () => {
    const a = queuedListen(meta, 1000, 5000, 0.111111);
    const b = queuedListen(meta, 1000, 5000, 0.222222);
    expect(a.id).not.toBe(b.id);
    expect(queuedListen(meta, 1000, 5000, 0.111111).id).toBe(a.id);
    expect(a.id).toMatch(/^[0-9a-z]+-[0-9a-z]{1,6}$/);
  });

  test('a play from a bad clock is not queued (enqueue skips it)', () => {
    expect(enqueue([], queuedListen(meta, 5, 5))).toEqual([]);
    expect(enqueue([], queuedListen(meta, T0 * 1000, T0 * 1000))).toHaveLength(1);
  });
});
