// The Web Audio gain for the iPhone web app (core/player/gain-graph.web.ts): Safari ignores <audio>.volume, so the shared
// element is routed through a GainNode there. Desktop browsers keep the element's volume. Fakes stand in for the browser.
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const CHROME = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

type Param = { value: number; setTargetAtTime(v: number): void };
class FakeContext {
  static made: FakeContext[] = [];
  state: 'running' | 'suspended' = 'suspended';
  currentTime = 0;
  destination = {};
  sources: unknown[] = [];
  gains: { gain: Param; connect(n: unknown): void }[] = [];
  listeners: Record<string, () => void> = {};
  constructor() {
    FakeContext.made.push(this);
  }
  addEventListener(e: string, fn: () => void) {
    this.listeners[e] = fn;
  }
  resume() {
    this.state = 'running';
    return Promise.resolve();
  }
  createMediaElementSource(el: unknown) {
    this.sources.push(el);
    return { connect() {} };
  }
  createGain() {
    const gain: Param = { value: 1, setTargetAtTime(v) { this.value = v; } };
    const node = { gain, connect() {} };
    this.gains.push(node);
    return node;
  }
}

const docListeners = new Map<string, ((...a: unknown[]) => void)[]>();
const g = globalThis as Record<string, unknown>;
const saved: Record<string, unknown> = {};
function setBrowser(ua: string, origin = 'https://music.example.com', touch = 5) {
  for (const k of ['navigator', 'location', 'window', 'document']) saved[k] = g[k];
  Object.defineProperty(g, 'navigator', { value: { userAgent: ua, maxTouchPoints: touch }, configurable: true, writable: true });
  Object.defineProperty(g, 'location', { value: { href: `${origin}/`, origin }, configurable: true, writable: true });
  g.window = { AudioContext: FakeContext };
  g.document = {
    hidden: false,
    addEventListener: (e: string, fn: (...a: unknown[]) => void) => docListeners.set(e, [...(docListeners.get(e) ?? []), fn]),
    removeEventListener: () => {},
  };
}
let n = 0;
const load = () => import(`../src/core/player/gain-graph.web?run${++n}`) as Promise<typeof import('../src/core/player/gain-graph.web')>;
const tap = () => docListeners.get('pointerdown')?.forEach((fn) => fn());
const el = (src: string) => ({ currentSrc: src, src }) as unknown as HTMLMediaElement;
const own = 'https://music.example.com/api/tracks/abc/stream';

beforeEach(() => {
  FakeContext.made.length = 0;
  docListeners.clear();
});
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete g[k];
    else Object.defineProperty(g, k, { value: v, configurable: true, writable: true });
  }
});

describe('the Web Audio gain path', () => {
  test('a browser that honours the element volume never touches Web Audio', async () => {
    setBrowser(CHROME, undefined, 0);
    const M = await load();
    expect(M.needsGainGraph()).toBe(false);
    expect(M.canSetLevel()).toBe(true);
    expect(M.setGraphLevel(el(own), 0.3)).toBe(false);
    expect(FakeContext.made).toHaveLength(0);
  });

  test('on the iPhone the element is routed through a gain after the first tap, and the level is the gain', async () => {
    setBrowser(IPHONE);
    const M = await load();
    expect(M.needsGainGraph()).toBe(true);
    expect(M.setGraphLevel(el(own), 0.316)).toBe(false); // before any tap there is no running context: element volume
    tap();
    await Promise.resolve();
    const ctx = FakeContext.made[0]!;
    expect(ctx.state).toBe('running');
    const e = el(own);
    expect(M.setGraphLevel(e, 0.316)).toBe(true);
    expect(ctx.sources).toEqual([e]);
    expect(M.graphLevel()).toBeCloseTo(0.316);
    // the sleep fade, a new song's gain: same node, no second source
    expect(M.setGraphLevel(e, 0.05)).toBe(true);
    expect(M.setGraphLevel(e, 1)).toBe(true); // once routed it stays routed, at full level
    expect(ctx.sources).toHaveLength(1);
    expect(ctx.gains).toHaveLength(1);
    expect(M.graphLevel()).toBe(1);
  });

  test('a song that needs no gain does not take the element over', async () => {
    setBrowser(IPHONE);
    const M = await load();
    tap();
    await Promise.resolve();
    expect(M.setGraphLevel(el(own), 1)).toBe(false);
    expect(FakeContext.made[0]!.sources).toHaveLength(0);
  });

  test('a source on another origin (a Navidrome or Jellyfin) is not routed: it would come out silent without CORS', async () => {
    setBrowser(IPHONE);
    const M = await load();
    tap();
    await Promise.resolve();
    expect(M.setGraphLevel(el('https://navidrome.example.org/rest/stream.view?id=x'), 0.3)).toBe(false);
    expect(FakeContext.made[0]!.sources).toHaveLength(0);
    // and a later own-origin song can still be routed
    expect(M.setGraphLevel(el(own), 0.3)).toBe(true);
  });

  test('the iPhone page is put in the playback audio session before the context is made, so the silent switch does not mute it', async () => {
    setBrowser(IPHONE);
    const session = { type: 'auto' };
    (g.navigator as Record<string, unknown>).audioSession = session;
    const M = await load();
    expect(session.type).toBe('auto'); // nothing yet: no context until the first tap
    tap();
    await Promise.resolve();
    expect(FakeContext.made).toHaveLength(1);
    expect(session.type).toBe('playback');
    expect(M.needsGainGraph()).toBe(true);
  });

  test('a browser without navigator.audioSession, or one that refuses the change, plays on as before', async () => {
    setBrowser(IPHONE);
    const M = await load();
    tap();
    await Promise.resolve();
    expect(FakeContext.made).toHaveLength(1); // no audioSession: nothing thrown, the context is made
    expect(M.needsGainGraph()).toBe(true);
    docListeners.clear();
    FakeContext.made.length = 0;
    setBrowser(IPHONE);
    const refusing = {
      get type() {
        return 'auto';
      },
      set type(_v: string) {
        throw new Error('refused');
      },
    };
    (g.navigator as Record<string, unknown>).audioSession = refusing;
    await load();
    tap();
    await Promise.resolve();
    expect(FakeContext.made).toHaveLength(1);
  });

  test('a desktop browser never gets its audio session changed', async () => {
    setBrowser(CHROME, undefined, 0);
    const session = { type: 'auto' };
    (g.navigator as Record<string, unknown>).audioSession = session;
    await load();
    tap();
    expect(session.type).toBe('auto');
  });

  test('a context iOS has not let run yet is not used', async () => {
    setBrowser(IPHONE);
    const M = await load();
    tap();
    await Promise.resolve();
    FakeContext.made[0]!.state = 'suspended';
    expect(M.setGraphLevel(el(own), 0.3)).toBe(false);
  });

  test('an interrupted context is resumed once a gain depends on it', async () => {
    setBrowser(IPHONE);
    const M = await load();
    tap();
    await Promise.resolve();
    const ctx = FakeContext.made[0]!;
    M.setGraphLevel(el(own), 0.3);
    ctx.state = 'suspended';
    ctx.listeners.statechange?.();
    await Promise.resolve();
    expect(ctx.state).toBe('running');
  });

  test('without Web Audio an iPhone can set no level (Settings says so); other browsers always can', async () => {
    setBrowser(IPHONE);
    (g.window as Record<string, unknown>).AudioContext = undefined;
    expect((await load()).canSetLevel()).toBe(false);
    setBrowser(CHROME, undefined, 0);
    (g.window as Record<string, unknown>).AudioContext = undefined;
    expect((await load()).canSetLevel()).toBe(true);
  });
});
