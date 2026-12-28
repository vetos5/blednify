// The playback engine (core/player/engine.ts) driven end to end against a fake native playlist. core/player/audio.ts is
// the seam: the fake below keeps the slots, current index and play state a real ExoPlayer playlist would, applies the
// engine's `editPlaylist` batches, and lets a test deliver the status events native would send (loaded, gapless
// advance, song finished, an error). Everything else of the engine is real: queue, window, offline rules, error
// handling, persistence. The invariants asserted are the ones in the header of engine.ts.
//
// Not covered, because it is native-only: the media3 lock-screen session itself (the fake only records the calls made
// to it) and the web backend (`audio.web.ts`).
import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';

import type { AppTrack } from '../src/core/types';
import type { SoundConfig } from '../src/core/player/sound-config';
import { appStateListeners, reactNativeStub } from './rn-stub';

const registrations: (() => void)[] = [];
const register = (path: string, factory: () => unknown) => {
  registrations.push(() => void mock.module(path, factory));
  mock.module(path, factory);
};
const BASE = 'https://music.example.com';

// --- Device modules ---------------------------------------------------------------------------------------------

const disk = new Map<string, string>();
let positionWrites = 0;
const kvStub = {
  getString: (k: string) => disk.get(k),
  getNumber: (k: string) => (disk.has(k) ? Number(disk.get(k)) : undefined),
  getBoolean: (k: string) => (disk.has(k) ? disk.get(k) === 'true' : undefined),
  set: (k: string, v: unknown) => {
    if (k === 'player.position.v1') positionWrites++;
    disk.set(k, String(v));
  },
  remove: (k: string) => void disk.delete(k),
};
type SettingsListener = (s: Record<string, unknown>, prev: Record<string, unknown>) => void;
/** The engine's `settingsStore.subscribe` callbacks (cleared per test); a test fires them to simulate a settings change. */
const settingsListeners: SettingsListener[] = [];
const settingsState = {
  serverUrl: BASE,
  accessToken: '',
  autoplay: false,
  normalization: 'auto',
  loudness: 'quiet', // the loudness tests raise it
  serverKind: 'blednify',
  streamQualityWifi: 'original',
  streamQualityMobile: null as string | null,
  streamQualityWeb: 'original',
};
/** Set by a test that plays from a Jellyfin server (stream URLs then carry the quality like the real app's). */
let jellyfinLogin: { user: string; token: string; userId: string; deviceId: string } | null = null;
/** Set by a test that plays from a Navidrome / Subsonic server. */
let subsonicLogin: { user: string; t: string; s: string } | null = null;
register('../src/core/settings', () => ({
  getServerBase: () => BASE,
  getSubsonic: () => subsonicLogin,
  getJellyfin: () => jellyfinLogin,
  isBlednifyServer: () => !jellyfinLogin,
  remoteUserOf: () => '',
  getJellyfinDeviceId: () => 'test-device',
  useServerBase: () => BASE,
  normalizeServerUrl: (u: string) => u,
  settingsStore: { getState: () => settingsState, subscribe: (l: SettingsListener) => (settingsListeners.push(l), () => {}) },
  kv: kvStub,
}));
/** Downloads the fake library knows (key → entry); a test adds one to make a remote song play offline. */
const libDownloads = new Map<string, { file: string; art: string | null }>();
register('../src/core/lib-index', () => {
  const state = { ready: true, liked: new Set(), downloads: libDownloads };
  return { libIndex: { getState: () => state, setState: () => {}, subscribe: () => () => {} } };
});
register('../src/core/paths', () => ({
  absUri: (rel: string | null) => (rel ? `file:///docs/${rel}` : null),
  relUri: (abs: string | null) => (abs ? abs.replace('file:///docs/', '') : null),
}));
register('../src/core/auth', () => ({ authHeadersFor: () => ({}), imageSourceFor: (uri: string) => ({ uri }) }));
const castEvents = new Map<string, ((event: unknown) => void)[]>();
const castLoads: { seconds: number; playing: boolean }[] = [];
const castCommands: { command: string; value: number | null }[] = [];
const castItems: unknown[] = [];
const fakeCast = {
  addListener(event: string, callback: (event: unknown) => void) {
    const listeners = castEvents.get(event) ?? [];
    listeners.push(callback);
    castEvents.set(event, listeners);
    return { remove() {} };
  },
  connect: async () => ({ session: 'session', name: 'Fake receiver' }),
  disconnect: async () => {},
  expose: async () => 'http://192.0.2.9:8080/private-media',
  revoke() {},
  forget() {},
  surface() {},
  load: async (json: string, seconds: number, playing: boolean) => {
    castLoads.push({ seconds, playing });
    castItems.push(JSON.parse(json));
    return JSON.stringify({ type: 'MEDIA_STATUS', status: [{
      mediaSessionId: 1, playerState: playing ? 'PLAYING' : 'PAUSED', currentTime: seconds,
      media: JSON.parse(json),
    }] });
  },
  queueNext: async (json: string) => {
    const media: unknown = JSON.parse(json);
    castItems.push(media);
    return JSON.stringify({ status: [{ items: [{ itemId: 2, media }] }] });
  },
  command: async (command: string, value: number | null) => {
    castCommands.push({ command, value });
    return '{}';
  },
};
register('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000000' }));
register('../src/core/query-client', () => ({
  queryClient: { getQueryData: () => undefined, invalidateQueries: () => Promise.resolve() },
}));
let localLibrary: AppTrack[] = [];
register('../src/core/library', () => ({ fetchLocalLibrary: async () => localLibrary, recordRecent: async () => {} }));
register('../src/core/stats', () => ({ localPlayCounts: async () => new Map(), localLikedKeys: async () => new Set(), noteListening: () => {}, notePlay: () => {}, playThresholdMs: (ms: number) => ms / 2 }));
register('../src/core/listenbrainz-sync', () => ({ lbNowPlaying: () => {}, lbPlayed: () => {} }));
register('../src/core/remote-sync', () => ({ reportNowPlaying: () => {}, reportPlayed: () => {}, reportProgress: () => {} }));
register('../src/core/player/lock-art', () => ({ lockArtwork: (uri: string | null) => uri ?? undefined, prefetchLockArtwork: () => {} }));

// react-native comes from test/rn-stub.ts (preloaded): bun fixes a mocked module's exports at its first mock. Registered
// again here so a test that sets `Platform.OS` reaches every module (another test file's own stub may be installed last).
register('react-native', () => reactNativeStub);

type NetState = { isConnected?: boolean | null; isInternetReachable?: boolean | null; type?: string | null };
const net = { state: { isConnected: true, isInternetReachable: true, type: 'WIFI' } as NetState, listeners: new Set<(s: NetState) => void>() };
register('expo-network', () => ({
  getNetworkStateAsync: async () => net.state,
  addNetworkStateListener: (fn: (s: NetState) => void) => {
    net.listeners.add(fn);
    return { remove: () => net.listeners.delete(fn) };
  },
}));
const emitNet = (s: NetState) => {
  net.state = s;
  for (const fn of [...net.listeners]) fn(s);
};

// --- The fake native playlist (the seam: core/player/audio.ts) ---------------------------------------------------

type Edit = { op: 'clear' } | { op: 'add'; source: { uri: string } } | { op: 'insert'; index: number; source: { uri: string } } | { op: 'remove'; index: number } | { op: 'skipTo'; index: number };
type Status = Record<string, unknown>;

class FakePlaylist {
  slots: { uri: string }[] = [];
  currentIndex = -1;
  playing = false;
  currentTime = 0;
  duration = 200;
  volume = 1;
  loop = 'none';
  destroyed = false;
  lockActive = false;
  /** Direct player calls the engine made, in order ('play', 'pause', 'next', 'seekTo:42', 'clear', ...). */
  calls: string[] = [];
  statusSubs = new Set<(s: Status) => void>();
  skipSubs = new Set<(d: 'next' | 'previous') => void>();
  seekSubs = new Set<(ms: number) => void>();

  get trackCount() {
    return this.slots.length;
  }
  addListener(_event: string, fn: (s: Status) => void) {
    this.statusSubs.add(fn);
    return { remove: () => this.statusSubs.delete(fn) };
  }
  play() {
    this.calls.push('play');
    this.playing = true;
  }
  pause() {
    this.calls.push('pause');
    this.playing = false;
  }
  next() {
    this.calls.push('next');
    if (this.currentIndex < this.slots.length - 1) {
      this.currentIndex++;
      this.currentTime = 0;
    }
  }
  async seekTo(s: number) {
    this.calls.push(`seekTo:${s}`);
    this.currentTime = s;
  }
  clear() {
    this.calls.push('clear');
    this.slots = [];
    this.currentIndex = -1;
    this.emit();
  }
  setActiveForLockScreen(active: boolean) {
    this.lockActive = active;
  }
  updateLockScreenMetadata() {}
  clearLockScreenControls() {
    this.lockActive = false;
  }
  destroy() {
    this.destroyed = true;
  }
  release() {}

  /** Native sends a status event describing its state now (plus `over`). */
  emit(over: Status = {}) {
    const status = {
      trackCount: this.slots.length,
      currentIndex: this.currentIndex,
      playing: this.playing,
      isLoaded: true,
      isBuffering: false,
      currentTime: this.currentTime,
      duration: this.duration,
      didJustFinish: false,
      ...over,
    };
    for (const fn of [...this.statusSubs]) fn(status);
  }
  /** Gapless auto-advance: native moves to the next slot by itself, JS hears about it afterwards. */
  advance() {
    this.currentIndex++;
    this.currentTime = 0;
    this.emit();
  }
  ids() {
    return this.slots.map((s) => idOf(s.uri));
  }
}

const playlists: FakePlaylist[] = [];
/** Every `editPlaylist` batch the engine sent, across players (each batch is one native call). */
const batches: Edit[][] = [];
const nat = () => playlists[playlists.length - 1];

/** What the engine told native about per-song gains (setItemGains), in order. */
const itemGainCalls: { gains: Record<string, number>; fade: number }[] = [];
/** What the engine told native about the songs whose seeks it must hand back to JS (setSeekRelay), in order. */
const seekRelayCalls: { uri: string; durationMs: number; offsetMs: number }[][] = [];
/** What the engine told native about Settings → Sound (setSoundConfig) and the mixes (setCrossfadePlan), per player. */
const soundCalls: (SoundConfig & { p: FakePlaylist })[] = [];
let detachUsb: (p: FakePlaylist) => Promise<void> = async () => {};
const mixCalls: { p: FakePlaylist; plan: { from: string; to: string; ms: number }[] }[] = [];
register('../src/core/player/audio', () => ({
  nativeCast: fakeCast,
  addRemoteTransportListener: () => ({ remove() {} }),
  setRoomControls: () => {},
  detachUsbForExternalOutput: (p: FakePlaylist) => detachUsb(p),
  setSoundConfig: (p: FakePlaylist, c: SoundConfig) => void soundCalls.push({ p, ...c }),
  setCrossfadePlan: (p: FakePlaylist, plan: { from: string; to: string; ms: number }[]) => void mixCalls.push({ p, plan: plan.map((x) => ({ ...x })) }),
  setSeekRelay: (_p: FakePlaylist, items: { uri: string; durationMs: number; offsetMs: number }[]) =>
    void seekRelayCalls.push(items.map((i) => ({ ...i }))),
  addRemoteSeekListener: (p: FakePlaylist, fn: (ms: number) => void) => {
    p.seekSubs.add(fn);
    return { remove: () => p.seekSubs.delete(fn) };
  },
  setItemGains: (_p: FakePlaylist, gains: Record<string, number>, fade: number) => void itemGainCalls.push({ gains: { ...gains }, fade }),
  createAudioPlaylist: () => {
    const p = new FakePlaylist();
    playlists.push(p);
    return p;
  },
  requestNotificationPermissionsAsync: async () => ({ granted: true }),
  setAudioModeAsync: async () => {},
  editPlaylist: (p: FakePlaylist, edits: Edit[]) => {
    batches.push(edits);
    for (const e of edits) {
      if (e.op === 'clear') {
        p.slots = [];
        p.currentIndex = -1;
        p.emit(); // like the web backend: the empty status arrives mid-edit
      } else if (e.op === 'add') p.slots.push({ uri: e.source.uri });
      else if (e.op === 'insert') {
        p.slots.splice(e.index, 0, { uri: e.source.uri });
        if (e.index <= p.currentIndex) p.currentIndex++;
      } else if (e.op === 'remove') {
        p.slots.splice(e.index, 1);
        if (e.index < p.currentIndex) p.currentIndex--;
      } else p.currentIndex = e.index;
    }
  },
  addRemoteSkipListener: (p: FakePlaylist, fn: (d: 'next' | 'previous') => void) => {
    p.skipSubs.add(fn);
    return { remove: () => p.skipSubs.delete(fn) };
  },
}));

/**
 * bun runs every test file's top level first, so by the time a test runs the registry holds the *last* file's mocks
 * (a later file's react-native stub has no AppState). Registering again before each fresh engine import makes this
 * file's stubs the ones the engine sees.
 */
const installMocks = () => registrations.forEach((r) => r());

// --- Fixtures ---------------------------------------------------------------------------------------------------

const { playerStore, progressStore, sleepStore } = await import('../src/core/player/store');
const { WINDOW_AHEAD } = await import('../src/core/player/window');
const { soundStore, setSound } = await import('../src/core/sound');
const { DEFAULT_SOUND } = await import('../src/core/sound-pure');
const { usbReportStore } = await import('../src/core/usb-sound');

const idOf = (uri: string) => /t\d+/.exec(uri)![0];
const base = { origin: 'remote', artist: 'Artist', album: 'Album', albumId: 'al1', artistId: 'ar1', durationMs: 200_000, trackNumber: null, discNumber: null, year: null, genre: null, mimeType: 'audio/mpeg', sizeBytes: 1, artworkUri: null, localUri: null, addedAt: '2026-01-01' } as const;
/** A song on the server (streamed). */
const remote = (n: number): AppTrack => ({ ...base, key: `r:t${n}`, id: `t${n}`, title: `Song ${n}`, streamUri: `${BASE}/api/tracks/t${n}/stream` });
/** An imported file on the phone: plays without the network. */
const local = (n: number): AppTrack => ({ ...base, origin: 'local', key: `l:t${n}`, id: `t${n}`, title: `Song ${n}`, streamUri: `file:///music/t${n}.mp3`, localUri: `file:///music/t${n}.mp3` });
const remotes = (n: number) => Array.from({ length: n }, (_, i) => remote(i));

type Engine = typeof import('../src/core/player/engine');
let seq = 0;
/** A fresh engine (its module state is the process state: restarting the app = importing it again). */
const boot = async () => (await import(`../src/core/player/engine?run${++seq}`)) as Engine;
const flush = () => new Promise((r) => setTimeout(r, 0));
const S = () => playerStore.getState();
const keys = () => S().queue.map((t) => idOf(t.key));
const current = () => (S().current ? idOf(S().current!.key) : null);
const ops = (from = 0) => batches.slice(from).flat();
const background = () => appStateListeners.forEach((fn) => fn('background'));

/** Start a queue and let native report it loaded and playing. */
async function startPlaying(E: Engine, tracks: AppTrack[], at = 0) {
  E.player.playTracks(tracks, at);
  await flush(); // the audio mode is set first, then native is told to play
  nat().emit();
}

const realFetch = globalThis.fetch;
beforeEach(() => {
  installMocks();
  disk.clear();
  castLoads.length = 0;
  castCommands.length = 0;
  castItems.length = 0;
  playlists.length = 0;
  batches.length = 0;
  itemGainCalls.length = 0;
  seekRelayCalls.length = 0;
  soundStore.setState(DEFAULT_SOUND);
  soundCalls.length = 0;
  detachUsb = async () => {};
  usbReportStore.setState({ report: undefined });
  mixCalls.length = 0;
  subsonicLogin = null;
  appStateListeners.length = 0;
  net.listeners.clear();
  net.state = { isConnected: true, isInternetReachable: true, type: 'WIFI' };
  settingsState.autoplay = false;
  localLibrary = [];
  settingsState.serverKind = 'blednify';
  settingsState.streamQualityWifi = 'original';
  settingsState.streamQualityMobile = null;
  jellyfinLogin = null;
  settingsState.loudness = 'quiet';
  settingsListeners.length = 0;
  settingsState.normalization = 'off'; // the normalisation tests turn it on (it would look up songs saved without tags)
  playerStore.setState({ queue: [], index: -1, autoFrom: 0, current: null, isPlaying: false, isBuffering: false, retrying: false, repeat: 'off', shuffle: false, error: null, errorId: 0 });
  progressStore.setState({ positionMs: 0, durationMs: 0 });
  sleepStore.setState({ timer: null });
  globalThis.fetch = (async () => new Response('ok')) as typeof fetch;
});
afterEach(() => {
  // Save and stop every timer the test left (the queue save, a network retry, a watchdog).
  background();
  for (const e of engines) e.player.pause();
  engines.length = 0;
  globalThis.fetch = realFetch;
});
const engines: Engine[] = [];
const fresh = async () => {
  const E = await boot();
  engines.push(E);
  return E;
};

describe('Cast output handoff', () => {
  const device = { id: 'receiver', name: 'Fake receiver', model: 'Fixture' };

  test('playing moves from native to Cast at the live position and back on explicit stop', async () => {
    const E = await fresh();
    await startPlaying(E, [local(1)]);
    const phone = nat();
    phone.currentTime = 37;
    await E.selectCastDevice(device);
    await flush();
    expect(phone.playing).toBe(false);
    expect(phone.destroyed).toBe(true);
    expect(castLoads).toEqual([{ seconds: 37, playing: true }]);
    E.player.seekTo(45_000);
    await flush();
    expect(castCommands).toContainEqual({ command: 'SEEK', value: 45 });
    await E.stopCasting();
    expect(nat()).not.toBe(phone);
    expect(S().isPlaying).toBe(true);
    expect(progressStore.getState().positionMs).toBe(45_000);
  });

  test('waits for the phone mixer to clear before Cast, then enables USB on the new phone player', async () => {
    const E = await fresh();
    setSound({ bitPerfectUsb: true });
    await startPlaying(E, [local(1)]);
    const phone = nat();
    expect(soundCalls.at(-1)).toMatchObject({ p: phone, bitPerfectUsb: true });
    phone.emit({ usb: { reason: 'active', bits: 24, rate: 96_000, name: 'DAC' } });
    expect(usbReportStore.getState().report?.reason).toBe('active');

    let mixerReleased!: () => void;
    detachUsb = (p) => {
      expect(p).toBe(phone);
      return new Promise<void>((resolve) => { mixerReleased = resolve; });
    };
    const selecting = E.selectCastDevice(device);
    await flush();
    expect(castLoads).toHaveLength(0);
    expect(phone.destroyed).toBe(false);
    mixerReleased();
    await selecting;
    await flush();
    expect(phone.destroyed).toBe(true);
    expect(usbReportStore.getState().report).toBeUndefined();
    expect(castLoads).toHaveLength(1);

    await E.stopCasting();
    expect(nat()).not.toBe(phone);
    expect(soundCalls.at(-1)).toMatchObject({ p: nat(), bitPerfectUsb: true });
    expect(usbReportStore.getState().report).toBeUndefined();
  });

  test('the same media URL in successive queue items advances only on the new Cast item', async () => {
    const E = await fresh();
    await startPlaying(E, [local(1), local(1)]);
    await E.selectCastDevice(device);
    await flush();
    expect(castItems).toHaveLength(2);
    const update = (item: number) => castEvents.get('castMessage')?.at(-1)?.({
      channel: 'urn:x-cast:com.google.cast.media',
      json: JSON.stringify({ type: 'MEDIA_STATUS', status: [{
        mediaSessionId: 1, currentItemId: item, playerState: 'PLAYING', currentTime: 2, media: castItems[item - 1],
      }] }),
    });
    update(1);
    expect(S().index).toBe(0);
    update(2);
    expect(S().index).toBe(1);
    await E.stopCasting();
  });

  test('entering Cast paused and losing the receiver never resume the phone', async () => {
    const E = await fresh();
    await startPlaying(E, [local(1)]);
    E.player.pause();
    nat().currentTime = 22;
    await E.selectCastDevice(device);
    await flush();
    expect(castLoads).toEqual([{ seconds: 22, playing: false }]);
    E.player.play();
    await flush();
    expect(castCommands).toContainEqual({ command: 'PLAY', value: null });
    castEvents.get('castLost')?.at(-1)?.(undefined);
    await flush();
    expect(S().isPlaying).toBe(false);
    expect(nat().playing).toBe(false);
    expect(progressStore.getState().positionMs).toBe(22_000);
  });
});

// --- Enqueue and play -------------------------------------------------------------------------------------------

describe('enqueue then play', () => {
  test('queuing songs creates no native player; Play loads the window and starts it', async () => {
    const E = await fresh();
    E.player.addToQueue(remotes(3));
    expect(keys()).toEqual(['t0', 't1', 't2']);
    expect(S().index).toBe(0);
    expect(S().isPlaying).toBe(false);
    expect(playlists).toHaveLength(0);

    E.player.play();
    expect(playlists).toHaveLength(1);
    expect(nat().ids()).toEqual(['t0', 't1', 't2']); // current + upcoming, nothing behind the first song
    expect(nat().currentIndex).toBe(0);
    expect(S().isPlaying).toBe(true);
    await flush();
    expect(nat().calls).toContain('play');
    expect(nat().lockActive).toBe(true);

    nat().emit({ currentTime: 1 });
    expect(S().isPlaying).toBe(true);
    expect(S().error).toBeNull();
    expect(progressStore.getState().positionMs).toBe(1000);
  });

  test('the window is the previous song, the current one and at most WINDOW_AHEAD upcoming', async () => {
    const E = await fresh();
    await startPlaying(E, remotes(12), 4);
    expect(nat().ids()).toEqual(['t3', 't4', 't5', 't6', 't7', 't8', 't9']);
    expect(nat().currentIndex).toBe(1);
    expect(nat().slots.length - 1 - nat().currentIndex).toBe(WINDOW_AHEAD);
    expect(keys()).toHaveLength(12); // the JS queue stays authoritative
  });

  test('every native edit is one editPlaylist batch, and the playlist itself is only changed through it', async () => {
    const E = await fresh();
    await startPlaying(E, remotes(8));
    const sent = batches.length;
    E.player.playNext([remote(20)]);
    expect(batches).toHaveLength(sent + 1);
    expect(nat().ids().slice(0, 3)).toEqual(['t0', 't20', 't1']); // inserted right after the current song
    expect(keys().slice(0, 3)).toEqual(['t0', 't20', 't1']);
    // The fake has no add/remove/insert of its own: anything but editPlaylist would have thrown.
  });

  test('a queued song removed or moved reaches native the same way, and removing the current one plays the next', async () => {
    const E = await fresh();
    await startPlaying(E, remotes(6));
    E.player.removeFromQueue(2);
    expect(keys()).toEqual(['t0', 't1', 't3', 't4', 't5']);
    expect(nat().ids().slice(0, 3)).toEqual(['t0', 't1', 't3']);
    E.player.moveInQueue(4, 1);
    expect(keys().slice(0, 3)).toEqual(['t0', 't5', 't1']);
    expect(nat().ids().slice(0, 3)).toEqual(['t0', 't5', 't1']);
    E.player.removeFromQueue(0);
    expect(current()).toBe('t5');
    expect(S().isPlaying).toBe(true); // still wanted: reloaded on the next song
    expect(nat().ids()[nat().currentIndex]).toBe('t5');
  });
});

// --- Next and previous ------------------------------------------------------------------------------------------

describe('next and previous', () => {
  test('Next on a pre-buffered song lets native advance (no reload) and the window follows', async () => {
    const E = await fresh();
    await startPlaying(E, remotes(5));
    const sent = batches.length;
    E.player.next();
    expect(nat().calls).toContain('next');
    expect(S().index).toBe(1); // JS moves at once
    nat().emit(); // native's event for the advance
    expect(S().index).toBe(1);
    expect(current()).toBe('t1');
    expect(ops(sent).some((e) => e.op === 'clear')).toBe(false); // the playing item was never rebuilt
    expect(playlists).toHaveLength(1);
    expect(nat().ids()[nat().currentIndex - 1]).toBe('t0'); // the slot behind is what Previous plays
  });

  test('Previous within the first seconds goes to the previous song, past them restarts the current one', async () => {
    const E = await fresh();
    await startPlaying(E, remotes(5), 2);
    E.player.previous();
    expect(current()).toBe('t1');
    expect(nat().ids()[nat().currentIndex]).toBe('t1');
    expect(S().isPlaying).toBe(true);

    nat().currentTime = 30;
    nat().emit();
    E.player.previous();
    expect(current()).toBe('t1'); // 30 s in: restart
    expect(nat().calls).toContain('seekTo:0');
    expect(progressStore.getState().positionMs).toBe(0);
  });

  test('Next on the last song wraps to the first and keeps playing; Previous on the first only restarts', async () => {
    const E = await fresh();
    await startPlaying(E, remotes(3), 2);
    E.player.next();
    expect(current()).toBe('t0');
    expect(S().isPlaying).toBe(true);
    nat().emit(); // loaded
    E.player.previous();
    expect(current()).toBe('t0'); // nothing behind the first song (repeat off)
    expect(nat().calls).toContain('seekTo:0');
  });

  test('a lock-screen Next native cannot serve (the last loaded slot) is handled like the in-app button', async () => {
    const E = await fresh();
    await startPlaying(E, remotes(2), 1);
    for (const fn of nat().skipSubs) fn('next');
    expect(current()).toBe('t0');
    for (const fn of nat().skipSubs) fn('previous');
    expect(S().queue).toHaveLength(2);
  });

  test('a burst of media-key presses is not overwritten by the next in-app skip (JS catches up to native first)', async () => {
    const E = await fresh();
    await startPlaying(E, remotes(6));
    nat().advance(); // lock-screen Next: native is on t1 and JS heard
    nat().currentIndex++; // another press whose event JS has not seen yet: native is on t2
    nat().currentTime = 0;
    E.player.next();
    expect(current()).toBe('t3'); // from t2, not from t1
  });
});

// --- Auto-advance on track end ----------------------------------------------------------------------------------

describe('auto-advance', () => {
  test('native advances gapless on its own: JS follows without editing the playing item, and tops the window up', async () => {
    const E = await fresh();
    await startPlaying(E, remotes(12));
    const sent = batches.length;
    for (let i = 1; i <= 4; i++) {
      nat().advance();
      expect(current()).toBe(`t${i}`);
    }
    expect(S().isPlaying).toBe(true);
    expect(ops(sent).some((e) => e.op === 'clear' || e.op === 'skipTo')).toBe(false);
    expect(playlists).toHaveLength(1);
    // The window ran low (two upcoming, below WINDOW_MIN) and was topped up to WINDOW_AHEAD from the song it ran low on.
    expect(nat().ids()).toContain('t8');
    expect(nat().ids()).not.toContain('t9');
    expect(nat().slots.length - 1 - nat().currentIndex).toBeLessThanOrEqual(WINDOW_AHEAD);
    expect(nat().slots.length - 1 - nat().currentIndex).toBeGreaterThanOrEqual(3);
  });

  test('the last song ending stops on the first one, paused, with the place reset', async () => {
    const E = await fresh();
    await startPlaying(E, remotes(2));
    nat().advance();
    expect(current()).toBe('t1');
    nat().emit({ didJustFinish: true, currentTime: 200 });
    expect(current()).toBe('t0');
    expect(S().isPlaying).toBe(false);
    expect(progressStore.getState().positionMs).toBe(0);
    expect(disk.get('player.position.v1')).toBe('0');
    expect(nat().calls.filter((c) => c === 'play')).toHaveLength(1); // not restarted
  });

  test('a finished event with songs still queued loads the next one (the window ended early)', async () => {
    const E = await fresh();
    await startPlaying(E, remotes(3));
    nat().emit({ didJustFinish: true });
    expect(current()).toBe('t1');
    expect(S().isPlaying).toBe(true);
    expect(nat().ids()[nat().currentIndex]).toBe('t1');
  });

  test('"end of song" sleep ends the native window at the current song and stops on the next one', async () => {
    const E = await fresh();
    await startPlaying(E, remotes(4));
    E.player.sleepAtEndOfSong();
    expect(nat().ids()).toEqual(['t0']); // nothing chained after the song that must be the last
    nat().emit({ didJustFinish: true });
    expect(current()).toBe('t1'); // Play resumes there
    expect(S().isPlaying).toBe(false);
    expect(sleepStore.getState().timer).toBeNull();
  });
});

// --- Volume normalisation ---------------------------------------------------------------------------------------

describe('volume normalisation', () => {
  /** A song with ReplayGain tags; -6.02 dB is a linear gain of 0.5. */
  const tagged = (n: number, gain: number | null, over: Partial<AppTrack> = {}): AppTrack => ({
    ...remote(n),
    rgTrackGain: gain,
    rgTrackPeak: null,
    rgAlbumGain: null,
    rgAlbumPeak: null,
    ...over,
  });

  test('each song plays at its own gain, also across a gapless advance; untagged songs play at 1', async () => {
    settingsState.normalization = 'track';
    const E = await fresh();
    await startPlaying(E, [tagged(0, -6.02), tagged(1, null), tagged(2, -20)]);
    expect(nat().volume).toBeCloseTo(0.5, 2);
    nat().advance();
    expect(nat().volume).toBe(1);
    nat().advance();
    expect(nat().volume).toBeCloseTo(0.1, 2);
  });

  test('a gain above 0 dB never amplifies, and the peak limits it', async () => {
    settingsState.normalization = 'track';
    const E = await fresh();
    await startPlaying(E, [tagged(0, 6), tagged(1, -1, { rgTrackPeak: 2 })]);
    expect(nat().volume).toBe(1);
    nat().advance();
    expect(nat().volume).toBeCloseTo(0.5, 2); // -1 dB is 0.89, but a peak of 2.0 allows at most 1 / 2
  });

  test('Off leaves the volume alone', async () => {
    settingsState.normalization = 'off';
    const E = await fresh();
    await startPlaying(E, [tagged(0, -12)]);
    expect(nat().volume).toBe(1);
  });

  test('Auto uses the album gain for an album playing in order, the song gain otherwise', async () => {
    settingsState.normalization = 'auto';
    const album = (n: number) => tagged(n, -6.02, { rgAlbumGain: -12.04, albumId: 'alX', trackNumber: n + 1 });
    const E = await fresh();
    await startPlaying(E, [album(0), album(1)]);
    expect(nat().volume).toBeCloseTo(0.25, 2);
    // one song on its own (from search): its own gain
    E.player.playTracks([album(0)], 0);
    await flush();
    nat().emit();
    expect(nat().volume).toBeCloseTo(0.5, 2);
    // the same album out of order
    E.player.playTracks([album(1), album(0)], 0);
    await flush();
    nat().emit();
    expect(nat().volume).toBeCloseTo(0.5, 2);
  });

  test('it multiplies the sleep timer fade instead of replacing it', async () => {
    settingsState.normalization = 'track';
    const { fadeGain } = await import('../src/core/player/sleep');
    const E = await fresh();
    await startPlaying(E, [tagged(0, -6.02), tagged(1, -6.02)]);
    E.player.sleepIn(0.1); // 6 s left: inside the fade
    const t = sleepStore.getState().timer as { deadline: number };
    const expected = 0.5 * fadeGain(t.deadline - Date.now());
    expect(expected).toBeLessThan(0.5);
    expect(nat().volume).toBeGreaterThan(0);
    expect(nat().volume).toBeCloseTo(expected, 1);
    nat().advance(); // the next song's gain keeps the fade
    expect(nat().volume).toBeLessThan(0.5);
    expect(nat().volume).toBeCloseTo(0.5 * fadeGain(t.deadline - Date.now()), 1);
    E.player.cancelSleep();
  });

  /** The last gains map the engine gave native, keyed by song id. */
  const lastGains = () => {
    const last = itemGainCalls.at(-1)!;
    return { gains: Object.fromEntries(Object.entries(last.gains).map(([uri, g]) => [idOf(uri), g])), fade: last.fade };
  };

  test('native is told every window song\'s gain before it advances, so it can apply it itself at the boundary', async () => {
    settingsState.normalization = 'track';
    const E = await fresh();
    await startPlaying(E, [tagged(0, -6.02), tagged(1, -12.04), remote(2)]);
    const { gains, fade } = lastGains();
    expect(Object.keys(gains).sort()).toEqual(['t0', 't1', 't2']);
    expect(gains.t0).toBeCloseTo(0.5, 2);
    expect(gains.t1).toBeCloseTo(0.25, 2); // the NEXT song's gain is already with native
    expect(gains.t2).toBe(1); // untagged: sent as 1, so the previous cut is undone at the boundary
    expect(fade).toBe(1);
    // JS still sets the current song's volume itself (the fallback, and all the web and iPhone have).
    expect(nat().volume).toBeCloseTo(0.5, 2);
    nat().advance();
    expect(nat().volume).toBeCloseTo(0.25, 2);
  });

  test('the Loudness setting raises the gain of tagged songs (still capped) and is re-applied when it changes', async () => {
    settingsState.normalization = 'track';
    const E = await fresh();
    await startPlaying(E, [tagged(0, -8), tagged(1, -1)]);
    expect(nat().volume).toBeCloseTo(10 ** (-8 / 20), 3);
    settingsState.loudness = 'loud';
    settingsListeners.forEach((l) => l({ ...settingsState }, { ...settingsState, loudness: 'quiet' }));
    expect(nat().volume).toBeCloseTo(10 ** (-4 / 20), 3);
    expect(lastGains().gains.t1).toBe(1); // -1 + 4 dB is capped at 1
    expect(lastGains().gains.t0).toBeCloseTo(10 ** (-4 / 20), 3);
  });

  test('a window edit carries the gains of the songs it adds', async () => {
    settingsState.normalization = 'track';
    const E = await fresh();
    await startPlaying(E, [tagged(0, -6.02), tagged(1, -6.02)]);
    const calls = itemGainCalls.length;
    E.player.playNext([tagged(9, -20)]);
    expect(itemGainCalls.length).toBeGreaterThan(calls);
    expect(Object.keys(lastGains().gains)).toContain('t9');
    expect(lastGains().gains.t9).toBeCloseTo(0.1, 2);
  });

  test('the sleep timer\'s fade goes along, so native multiplies it like JS does', async () => {
    settingsState.normalization = 'track';
    const E = await fresh();
    await startPlaying(E, [tagged(0, -6.02), tagged(1, -6.02)]);
    E.player.sleepIn(0.1); // inside the fade
    expect(lastGains().fade).toBeLessThan(1);
    expect(lastGains().fade).toBeGreaterThan(0);
    E.player.cancelSleep();
    expect(lastGains().fade).toBe(1);
  });

  test('normalisation off sends no gains; the iPhone and the web, which have no native hook, send none either', async () => {
    settingsState.normalization = 'off';
    const E = await fresh();
    await startPlaying(E, [tagged(0, -6.02), tagged(1, -6.02)]);
    expect(lastGains().gains).toEqual({});
    itemGainCalls.length = 0;
    settingsState.normalization = 'track';
    reactNativeStub.Platform.OS = 'ios';
    try {
      const F = await fresh();
      await startPlaying(F, [tagged(0, -6.02), tagged(1, -6.02)]);
      expect(itemGainCalls).toEqual([]);
      expect(nat().volume).toBeCloseTo(0.5, 2); // the JS path is unchanged
    } finally {
      reactNativeStub.Platform.OS = 'android';
    }
  });

  test('a song saved before tags existed is looked up once', async () => {
    settingsState.normalization = 'track';
    const asked: string[] = [];
    globalThis.fetch = (async (url: string | URL | Request) => {
      asked.push(String(url));
      return Response.json({ ...remote(0), rgTrackGain: -6.02, rgTrackPeak: 0.9, rgAlbumGain: null, rgAlbumPeak: null });
    }) as typeof fetch;
    const E = await fresh();
    await startPlaying(E, [remote(0), remote(1)]); // copies without any rg field
    await new Promise((r) => setTimeout(r, 20));
    expect(asked.filter((u) => u.includes('/api/tracks/t0'))).toHaveLength(1);
    expect(nat().volume).toBeCloseTo(0.5, 2);
  });
});

describe('looking up tags a saved song lacks', () => {
  const lookups = (asked: string[], id: string) => asked.filter((u) => u.includes(`/api/tracks/${id}`) && !u.includes('/stream'));

  test('a song the server says it does not have (404) is asked about once, not at every song change', async () => {
    settingsState.normalization = 'track';
    const asked: string[] = [];
    globalThis.fetch = (async (url: string | URL | Request) => {
      asked.push(String(url));
      return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
    }) as typeof fetch;
    const E = await fresh();
    await startPlaying(E, remotes(4));
    await new Promise((r) => setTimeout(r, 20));
    expect(lookups(asked, 't1')).toHaveLength(1);
    nat().advance(); // t1 is the current song now: the window moves, the lookups run again
    await new Promise((r) => setTimeout(r, 20));
    nat().advance();
    await new Promise((r) => setTimeout(r, 20));
    expect(lookups(asked, 't1')).toHaveLength(1);
    expect(lookups(asked, 't2')).toHaveLength(1);
  });

  test('a server error or a dropped connection is asked again at the next song change', async () => {
    settingsState.normalization = 'track';
    const asked: string[] = [];
    let mode: 'boom' | 'down' = 'boom';
    globalThis.fetch = (async (url: string | URL | Request) => {
      asked.push(String(url));
      if (mode === 'down') throw new TypeError('Network request failed');
      return new Response('', { status: 503 });
    }) as typeof fetch;
    const E = await fresh();
    await startPlaying(E, remotes(4));
    await new Promise((r) => setTimeout(r, 20));
    const before = lookups(asked, 't1').length;
    expect(before).toBe(1);
    mode = 'down';
    nat().advance();
    await new Promise((r) => setTimeout(r, 20));
    expect(lookups(asked, 't1').length).toBeGreaterThan(before);
  });
});

describe('a change of server kind', () => {
  test('the queue loses the old server\'s songs and keeps downloads and on-device ones', async () => {
    const E = await fresh();
    const downloaded = { ...remote(2), localUri: `file:///docs/music/t2.mp3` };
    libDownloads.set('r:t2', { file: 'music/t2.mp3', art: null });
    try {
      await startPlaying(E, [remote(0), remote(1), downloaded, local(3), remote(4)], 2);
      expect(current()).toBe('t2');
      E.dropServerSongs();
      expect(keys()).toEqual(['t2', 't3']);
      expect(current()).toBe('t2'); // a downloaded song plays on
    } finally {
      libDownloads.delete('r:t2');
    }
  });

  test('the song playing counts: when it is the old server\'s, the next song that survives plays', async () => {
    const E = await fresh();
    await startPlaying(E, [remote(0), remote(1), local(2), remote(3)], 1);
    E.dropServerSongs();
    expect(keys()).toEqual(['t2']);
    expect(current()).toBe('t2');
    expect(S().isPlaying).toBe(true);
  });

  test('a queue of nothing but the old server\'s songs ends up empty and stopped', async () => {
    const E = await fresh();
    await startPlaying(E, remotes(3));
    E.dropServerSongs();
    expect(keys()).toEqual([]);
    expect(S().isPlaying).toBe(false);
  });
});

// --- Errors -----------------------------------------------------------------------------------------------------

describe('playback errors', () => {
  test('a broken file skips to the next song and says why', async () => {
    const E = await fresh();
    await startPlaying(E, remotes(4));
    nat().emit({ error: { code: 4001, message: 'Decoder failed' } });
    expect(current()).toBe('t1');
    expect(S().error).toContain('damaged or unsupported');
    expect(S().error).toContain('Song 0');
    expect(S().isPlaying).toBe(true);
    nat().emit(); // the next song plays
    expect(S().error).toBeNull();
  });

  test('a song gone from the server (404) is skipped too', async () => {
    const E = await fresh();
    await startPlaying(E, remotes(3));
    nat().emit({ error: { code: 2004, httpStatus: 404 } });
    expect(current()).toBe('t1');
    expect(S().error).toContain('no longer on the server');
  });

  test('errors in a row stop playback after MAX_ERROR_STREAK instead of burning through the queue', async () => {
    const E = await fresh();
    await startPlaying(E, remotes(8));
    for (let i = 0; i < 3; i++) nat().emit({ error: { code: 4001 } });
    expect(current()).toBe('t2');
    expect(S().isPlaying).toBe(false);
    expect(nat().calls.filter((c) => c === 'clear')).toHaveLength(0); // no further reload was started
  });

  test('a refused token stops at once: every following song would fail the same way', async () => {
    const E = await fresh();
    await startPlaying(E, remotes(4));
    nat().emit({ error: { code: 2004, httpStatus: 401 } });
    expect(current()).toBe('t0');
    expect(S().isPlaying).toBe(false);
    expect(S().error).toContain('access token');
  });

  test('a dropped connection keeps the song and its place, retries in the same player, and resumes', async () => {
    const E = await fresh();
    await startPlaying(E, remotes(4));
    nat().emit({ currentTime: 42, playing: true });
    expect(progressStore.getState().positionMs).toBe(42_000);
    const sent = batches.length;

    nat().emit({ error: { code: 2001 }, playing: false, isLoaded: false });
    expect(current()).toBe('t0'); // not skipped
    expect(S().retrying).toBe(true);
    expect(S().error).toContain('Retrying');
    expect(progressStore.getState().positionMs).toBe(42_000); // the place survives the outage

    emitNet({ isConnected: true, isInternetReachable: true, type: 'WIFI' }); // the network is back: retry now
    expect(batches.length).toBe(sent + 1);
    expect(batches[sent]).toEqual([]); // an empty batch re-prepares the idle player in place: no rebuild
    expect(playlists).toHaveLength(1);

    nat().emit({ currentTime: 42.5, playing: true });
    expect(S().retrying).toBe(false);
    expect(S().error).toBeNull();
    expect(S().isPlaying).toBe(true);
    expect(current()).toBe('t0');
  });
});

// --- Offline ----------------------------------------------------------------------------------------------------

describe('offline playback', () => {
  const mixed = () => [local(0), remote(1), local(2), remote(3), local(4)];

  test('offline the window chains only songs that play without the network, and Previous steps over streamed ones', async () => {
    const E = await fresh();
    await startPlaying(E, mixed());
    expect(nat().ids()).toEqual(['t0', 't1', 't2', 't3', 't4']); // online: everything is chained
    E.player.jumpTo(1); // a streamed song
    nat().emit();

    // The connection is gone: streaming t1 fails, so the player moves on to the next downloaded song.
    net.state = { isConnected: false, isInternetReachable: false, type: 'NONE' };
    nat().emit({ error: { code: 2002 }, playing: false, isLoaded: false });
    await flush();
    await flush();
    expect(current()).toBe('t2');
    expect(S().error).toContain('Offline');
    expect(S().isPlaying).toBe(true);
    expect(nat().ids()).toEqual(['t0', 't2', 't4']); // t1 and t3 are streamed: left out, also behind the current song
    expect(nat().ids()[nat().currentIndex]).toBe('t2');
  });

  test('offline: Next, a song ending and Previous all land on a downloaded song', async () => {
    const E = await fresh();
    await startPlaying(E, mixed());
    E.player.jumpTo(1);
    nat().emit();
    net.state = { isConnected: false, isInternetReachable: false, type: 'NONE' };
    nat().emit({ error: { code: 2002 }, playing: false, isLoaded: false });
    await flush();
    await flush();
    nat().emit();
    expect(current()).toBe('t2');

    E.player.previous();
    expect(current()).toBe('t0'); // over the streamed t1
    nat().emit();
    E.player.next();
    expect(current()).toBe('t2'); // over t1 again
    nat().emit();
    nat().advance(); // the song ends: native's next slot is t4, not the streamed t3
    expect(current()).toBe('t4');
    // Next on the last downloaded song wraps to the first downloaded one.
    E.player.next();
    expect(current()).toBe('t0');
  });

  test('back online the window is filled with the streamed songs again', async () => {
    const E = await fresh();
    await startPlaying(E, mixed());
    E.player.jumpTo(1);
    nat().emit();
    net.state = { isConnected: false, isInternetReachable: false, type: 'NONE' };
    nat().emit({ error: { code: 2002 }, playing: false, isLoaded: false });
    await flush();
    await flush();
    nat().emit();
    expect(nat().ids()).toEqual(['t0', 't2', 't4']);

    emitNet({ isConnected: true, isInternetReachable: true, type: 'WIFI' });
    expect(current()).toBe('t2'); // nothing moves
    expect(nat().ids()).toEqual(['t1', 't2', 't3', 't4']); // the slot behind is t1 again, and t3 is chained
    expect(playlists).toHaveLength(1);
  });
});

// --- Repeat -----------------------------------------------------------------------------------------------------

describe('repeat', () => {
  test('repeat-all wraps the upcoming slots to the start of the queue and native advances into the wrap', async () => {
    const E = await fresh();
    E.player.setRepeat('all');
    await startPlaying(E, remotes(3), 2);
    expect(nat().ids()).toEqual(['t1', 't2', 't0', 't1']); // behind: t1, current t2, then the wrap t0 and t1
    expect(nat().currentIndex).toBe(1);
    nat().advance(); // t2 ends, native moves into t0
    expect(current()).toBe('t0');
    expect(S().isPlaying).toBe(true);
    expect(playlists).toHaveLength(1);
  });

  test('repeat-all: Next and Previous wrap in the app too', async () => {
    const E = await fresh();
    E.player.setRepeat('all');
    await startPlaying(E, remotes(3), 2);
    E.player.next();
    expect(current()).toBe('t0');
    nat().emit();
    E.player.previous();
    expect(current()).toBe('t2'); // the first song's previous is the last
  });

  test('repeat-all over one song plays it again when it ends', async () => {
    const E = await fresh();
    E.player.setRepeat('all');
    await startPlaying(E, remotes(1));
    nat().emit({ didJustFinish: true });
    expect(current()).toBe('t0');
    expect(S().isPlaying).toBe(true);
  });

  test('turning repeat off removes the wrapped slots; repeat-one loops natively unless "end of song" is armed', async () => {
    const E = await fresh();
    E.player.setRepeat('all');
    await startPlaying(E, remotes(3), 2);
    E.player.setRepeat('off');
    expect(nat().ids()).toEqual(['t1', 't2']); // nothing after the last song; the slot behind stays
    E.player.setRepeat('one');
    expect(nat().loop).toBe('single');
    E.player.sleepAtEndOfSong();
    expect(nat().loop).toBe('none');
  });
});

// --- Restart ----------------------------------------------------------------------------------------------------

describe('restoring the queue after a restart', () => {
  test('four ticks per second save once, an external pause saves the remainder and paused events stay idle', async () => {
    const E = await fresh();
    await startPlaying(E, remotes(2));
    positionWrites = 0;
    for (let tick = 1; tick <= 19; tick++) nat().emit({ currentTime: tick / 4, playing: true });
    expect(positionWrites).toBe(4);
    expect(disk.get('player.position.v1')).toBe('4000');
    nat().emit({ currentTime: 4.8, playing: false });
    expect(disk.get('player.position.v1')).toBe('4800');
    for (let i = 0; i < 20; i++) nat().emit({ currentTime: 4.8, playing: false });
    expect(positionWrites).toBe(5);
  });

  test('a stale tick after seeking cannot overwrite the saved destination', async () => {
    const E = await fresh();
    await startPlaying(E, remotes(2));
    E.player.seekTo(42_000);
    nat().emit({ currentTime: 3, playing: true });
    expect(disk.get('player.position.v1')).toBe('42000');
  });

  test('the queue, the song, the modes and the place come back; Play resumes there', async () => {
    const A = await fresh();
    A.player.setRepeat('all');
    await startPlaying(A, remotes(5), 3);
    nat().emit({ currentTime: 42, playing: true });
    A.player.addToQueue([remote(9)]);
    background(); // the app goes to the background: position saved, queue flushed
    expect(disk.get('player.position.v1')).toBe('42000');
    const savedQueue = disk.get('player.queue.v2');
    expect(savedQueue).toBeTruthy();

    // The process dies and starts again.
    playlists.length = 0;
    playerStore.setState({ queue: [], index: -1, current: null, repeat: 'off', isPlaying: false });
    progressStore.setState({ positionMs: 0, durationMs: 0 });
    const B = await fresh();
    // First frame: only the saved head (modes and the current song) is read, so the mini player has its song.
    expect(S().repeat).toBe('all');
    expect(current()).toBe('t3');
    expect(progressStore.getState().positionMs).toBe(42_000);
    expect(playlists).toHaveLength(0); // nothing plays on its own

    B.restoreQueue();
    expect(keys()).toEqual(['t0', 't1', 't2', 't3', 't4', 't9']);
    expect(S().index).toBe(3);
    expect(current()).toBe('t3');
    expect(playlists).toHaveLength(0);

    B.player.play();
    expect(nat().ids()[nat().currentIndex]).toBe('t3');
    expect(nat().calls).toContain('seekTo:42'); // the place is handed to native before it loads
    expect(progressStore.getState().positionMs).toBe(42_000);
    await flush();
    nat().emit({ currentTime: 42 });
    await flush();
    expect(nat().calls).toContain('play');
    expect(S().isPlaying).toBe(true);
    expect(progressStore.getState().positionMs).toBe(42_000);
  });

  test('the first library refresh picks up downloads when restoring and later refreshes follow removals', async () => {
    const A = await fresh();
    await startPlaying(A, remotes(3), 1);
    background();
    const B = await fresh();
    expect(S().queue).toHaveLength(1);
    libDownloads.set('r:t1', { file: 'music/t1.mp3', art: 'art/t1.jpg' });
    try {
      B.refreshQueueTracks();
      expect(keys()).toEqual(['t0', 't1', 't2']);
      expect(S().current?.streamUri).toBe('file:///docs/music/t1.mp3');
      expect(S().current?.artworkUri).toBe('file:///docs/art/t1.jpg');
    } finally {
      libDownloads.delete('r:t1');
    }
    B.refreshQueueTracks();
    expect(S().current?.streamUri).toContain('/api/tracks/t1/stream');
    expect(S().current?.localUri).toBeNull();
  });

  test('the first player call restores the queue by itself (before the app has done so)', async () => {
    const A = await fresh();
    await startPlaying(A, remotes(4), 1);
    background();
    playlists.length = 0;
    playerStore.setState({ queue: [], index: -1, current: null });
    const B = await fresh();
    B.player.next(); // no restoreQueue() call first
    expect(keys()).toEqual(['t0', 't1', 't2', 't3']);
    expect(current()).toBe('t2');
  });

  test('a queue saved before the index key caught up: the current song is found by its key', async () => {
    const A = await fresh();
    await startPlaying(A, remotes(4), 1);
    background();
    // The state key was written for song t3, the queue key (saved later) still says index 1: a crash in between.
    const st = JSON.parse(disk.get('player.state.v1')!);
    disk.set('player.state.v1', JSON.stringify({ ...st, index: 1, cur: st.cur }));
    const q = JSON.parse(disk.get('player.queue.v2')!);
    // Reorder: the saved queue lists t3 first now.
    q.rows = [q.rows[3], q.rows[0], q.rows[1], q.rows[2]];
    q.original = [0, 1, 2, 3];
    disk.set('player.queue.v2', JSON.stringify(q));
    disk.set('player.state.v1', JSON.stringify({ ...st, index: 2, cur: q.rows[0] }));
    const B = await fresh();
    B.restoreQueue();
    expect(current()).toBe('t3');
    expect(S().index).toBe(0);
  });

  test('a queue in the old v1 format is migrated to v2 and the old key removed', async () => {
    disk.set('player.queue.v1', JSON.stringify({ queue: [local(0), local(1)], original: [0, 1] }));
    disk.set('player.state.v1', JSON.stringify({ index: 1, repeat: 'off', shuffle: false }));
    const B = await fresh();
    B.restoreQueue();
    expect(keys()).toEqual(['t0', 't1']);
    expect(S().index).toBe(1);
    expect(disk.has('player.queue.v1')).toBe(false);
    expect(disk.has('player.queue.v2')).toBe(true);
  });

  test('an unreadable saved queue leaves an empty player instead of throwing', async () => {
    disk.set('player.queue.v2', '{not json');
    disk.set('player.state.v1', JSON.stringify({ index: 2, repeat: 'off', shuffle: false }));
    const B = await fresh();
    expect(() => B.restoreQueue()).not.toThrow();
    expect(S().queue).toEqual([]);
    expect(S().index).toBe(-1);
    B.player.play(); // nothing to play: no native player, no crash
    expect(playlists).toHaveLength(0);
  });
});

// --- Seeking converted streams ----------------------------------------------------------------------------------

describe('seeking a converted Navidrome / Jellyfin stream', () => {
  const login = { user: 'demo', token: 'tok', userId: 'u1', deviceId: 'd1' };
  /** A lossless song: any streaming quality below Original converts it. */
  const flac = (n: number): AppTrack => ({ ...remote(n), lossless: true, mimeType: 'audio/flac', bitrate: 900 });
  const seeks = () => nat().calls.filter((c) => c.startsWith('seekTo:'));

  /** On Android a converted Jellyfin song streams as HLS (seekable); the iPhone and the web app still get the progressive stream. */
  afterEach(() => {
    reactNativeStub.Platform.OS = 'android';
  });

  function onJellyfin(quality: 'original' | 'normal', os: 'android' | 'ios' = 'ios') {
    reactNativeStub.Platform.OS = os;
    jellyfinLogin = login;
    settingsState.serverKind = 'jellyfin';
    settingsState.streamQualityWifi = quality;
    settingsState.streamQualityMobile = quality;
  }

  test('a converted song ignores the seek: no native seek, the position stays, the caller is told', async () => {
    onJellyfin('normal');
    const E = await fresh();
    await startPlaying(E, [flac(0), flac(1)]);
    expect(nat().slots[0]!.uri).toContain('maxStreamingBitrate=160000'); // it really is the converted stream
    expect(nat().slots[0]!.uri).toContain('/universal?'); // progressive, not HLS
    nat().emit({ currentTime: 30 });
    expect(E.player.seekTo(120_000)).toBe(false);
    expect(seeks()).toEqual([]);
    expect(progressStore.getState().positionMs).toBe(30_000);
  });

  test('on Android a converted Jellyfin song streams as HLS, which lists every segment and seeks', async () => {
    onJellyfin('normal', 'android');
    const E = await fresh();
    await startPlaying(E, [flac(0), flac(1)]);
    expect(nat().slots[0]!.uri).toContain('/Audio/t0/main.m3u8?');
    expect(E.player.seekTo(120_000)).toBe(true);
    expect(seeks()).toEqual(['seekTo:120']);
  });

  test('startedKbps is what the playing song was loaded at, not the setting as it is now', async () => {
    onJellyfin('normal');
    const E = await fresh();
    await startPlaying(E, [flac(0), flac(1)]);
    expect(E.startedKbps('r:t0')).toBe(160);
    settingsState.streamQualityWifi = 'low';
    settingsState.streamQualityMobile = 'low';
    expect(E.startedKbps('r:t0')).toBe(160); // the quality change applies from the next song
    expect(E.startedKbps('r:t1')).toBeUndefined(); // not the song playing: the caller uses the setting
    expect(E.startedKbps('nope')).toBeUndefined();
  });

  test('back to the start (Previous, a restart) still goes through', async () => {
    onJellyfin('normal');
    const E = await fresh();
    await startPlaying(E, [flac(0)]);
    nat().emit({ currentTime: 30 });
    expect(E.player.seekTo(0)).toBe(true);
    expect(seeks()).toEqual(['seekTo:0']);
  });

  test('at Original the stream is the file itself and seeks', async () => {
    onJellyfin('original');
    const E = await fresh();
    await startPlaying(E, [flac(0)]);
    expect(nat().slots[0]!.uri).not.toContain('maxStreamingBitrate');
    expect(E.player.seekTo(120_000)).toBe(true);
    expect(seeks()).toEqual(['seekTo:120']);
  });

  test('a song the server leaves as it is (already below the cap) seeks even at a converting quality', async () => {
    onJellyfin('normal');
    const E = await fresh();
    await startPlaying(E, [{ ...remote(0), bitrate: 128, mimeType: 'audio/mpeg' }]);
    expect(E.player.seekTo(60_000)).toBe(true);
  });

  test('a Blednify server converts into a cached file, so its converted songs seek', async () => {
    settingsState.streamQualityWifi = 'normal';
    const E = await fresh();
    await startPlaying(E, [flac(0)]);
    expect(nat().slots[0]!.uri).toContain('kbps=160');
    expect(E.player.seekTo(120_000)).toBe(true);
  });

  test('a quality change made mid-song does not change what the playing song can do', async () => {
    onJellyfin('original');
    const E = await fresh();
    await startPlaying(E, [flac(0), flac(1)]);
    settingsState.streamQualityWifi = 'normal'; // applies from the next song
    expect(E.player.seekTo(120_000)).toBe(true);
  });
});

// --- Seeking a converted Navidrome stream: reload at timeOffset ---------------------------------------------------

describe('seeking a converted Navidrome stream by reloading it at the place', () => {
  const login = { user: 'demo', t: 'tok', s: 'salt' };
  const flac = (n: number): AppTrack => ({ ...remote(n), lossless: true, mimeType: 'audio/flac', bitrate: 900 });
  const seeks = () => nat().calls.filter((c) => c.startsWith('seekTo:'));
  const uris = () => nat().slots.map((s) => s.uri);

  function onNavidrome(type: string | null, quality: 'original' | 'high' | 'normal' | 'low' = 'normal') {
    subsonicLogin = login;
    settingsState.serverKind = 'subsonic';
    settingsState.streamQualityWifi = quality;
    settingsState.streamQualityMobile = quality;
    if (type) disk.set('subsonic.flavor', JSON.stringify({ base: BASE, user: 'demo', type }));
  }

  test('a seek reloads the song at that second: the stream starts there, the position and length stay the song\'s', async () => {
    onNavidrome('navidrome');
    const E = await fresh();
    await startPlaying(E, [flac(0), flac(1)]);
    expect(uris()[0]).toContain('maxBitRate=160');
    expect(uris()[0]).not.toContain('timeOffset');
    nat().emit({ currentTime: 30 });
    expect(E.player.seekTo(120_400)).toBe(true);
    expect(seeks()).toEqual([]); // no native seek: ExoPlayer would restart an unseekable stream
    expect(uris()[0]).toContain('timeOffset=120');
    expect(uris()).toHaveLength(2); // the next song is still chained
    expect(progressStore.getState()).toMatchObject({ positionMs: 120_000, durationMs: 200_000 });
    // The reloaded stream is 80 s long and native counts from its start.
    nat().currentIndex = 0;
    nat().duration = 80;
    nat().emit({ currentTime: 5 });
    expect(progressStore.getState()).toMatchObject({ positionMs: 125_000, durationMs: 200_000 });
    expect(E.player.seekTo(60_000)).toBe(true); // a second seek replaces the offset, it doesn't stack
    expect(uris()[0]!.match(/timeOffset=/g)).toHaveLength(1);
    expect(uris()[0]).toContain('timeOffset=60');
  });

  test('gapless into the next song still works, and the next song starts at its own start', async () => {
    onNavidrome('navidrome');
    const E = await fresh();
    await startPlaying(E, [flac(0), flac(1)]);
    E.player.seekTo(150_000);
    nat().emit({ currentTime: 2 });
    expect(current()).toBe('t0');
    nat().advance(); // native moves on by itself
    expect(current()).toBe('t1');
    expect(progressStore.getState().positionMs).toBe(0);
    nat().emit({ currentTime: 3 });
    expect(progressStore.getState().positionMs).toBe(3_000); // no leftover offset
    expect(uris().some((u) => u.includes('timeOffset') && idOf(u) === 't1')).toBe(false);
  });

  test('back to the start (Previous, a restart) loads the song from its start again', async () => {
    onNavidrome('navidrome');
    const E = await fresh();
    await startPlaying(E, [flac(0)]);
    E.player.seekTo(120_000);
    expect(E.player.seekTo(0)).toBe(true);
    expect(uris()[0]).not.toContain('timeOffset');
    expect(progressStore.getState().positionMs).toBe(0);
  });

  test('a paused song stays paused after the seek', async () => {
    onNavidrome('navidrome');
    const E = await fresh();
    await startPlaying(E, [flac(0)]);
    E.player.pause();
    nat().calls.length = 0;
    expect(E.player.seekTo(90_000)).toBe(true);
    await flush();
    expect(uris()[0]).toContain('timeOffset=90');
    expect(nat().calls).not.toContain('play');
    expect(S().isPlaying).toBe(false);
  });

  test('a song the server leaves as it is, or an Original stream, seeks natively', async () => {
    onNavidrome('navidrome', 'original');
    const E = await fresh();
    await startPlaying(E, [flac(0)]);
    expect(E.player.seekTo(120_000)).toBe(true);
    expect(seeks()).toEqual(['seekTo:120']);
    expect(uris()[0]).not.toContain('timeOffset');
  });

  test('a server that did not say it is Navidrome keeps the guard: the seek is ignored', async () => {
    for (const type of [null, 'gonic']) {
      onNavidrome(type);
      const E = await fresh();
      await startPlaying(E, [flac(0)]);
      nat().emit({ currentTime: 30 });
      expect(E.player.seekTo(120_000)).toBe(false);
      expect(seeks()).toEqual([]);
      expect(uris()[0]).not.toContain('timeOffset');
      expect(progressStore.getState().positionMs).toBe(30_000);
    }
  });

  test('a seek from the lock screen, notification or car takes the same path (a place in the song)', async () => {
    onNavidrome('navidrome');
    const E = await fresh();
    await startPlaying(E, [flac(0), flac(1)]);
    // Native is told which songs ExoPlayer can't seek.
    expect(seekRelayCalls.at(-1)!.map((i) => idOf(i.uri))).toEqual(['t0', 't1']);
    for (const fn of [...nat().seekSubs]) fn(40_000);
    expect(uris()[0]).toContain('timeOffset=40');
    // Native shows the song's clock (offset + the stream's position), so the next seek is a place in the song too.
    for (const fn of [...nat().seekSubs]) fn(50_000);
    expect(uris()[0]).toContain('timeOffset=50');
    expect(uris()[0]!.match(/timeOffset=/g)).toHaveLength(1);
    expect(seeks()).toEqual([]);
  });

  test('native is told each song\'s length and where its stream starts, so the session shows the song\'s clock and a seek bar', async () => {
    onNavidrome('navidrome');
    const E = await fresh();
    await startPlaying(E, [flac(0), flac(1)]);
    // t0 is playing, t1 is chained: both known by length, both start at their own start.
    expect(seekRelayCalls.at(-1)!.map((i) => [idOf(i.uri), i.durationMs, i.offsetMs])).toEqual([
      ['t0', 200_000, 0],
      ['t1', 200_000, 0],
    ]);
    for (const fn of [...nat().seekSubs]) fn(70_000);
    // The reload at 70 s: the same song, its stream now starts at 70 s; the song after it is unchanged.
    const last = seekRelayCalls.at(-1)!.map((i) => [idOf(i.uri), i.durationMs, i.offsetMs]);
    expect(last).toEqual([
      ['t0', 200_000, 70_000],
      ['t1', 200_000, 0],
    ]);
  });

  test('a song of unknown length, or on a server that can\'t start anywhere, is relayed without a length: no seek bar', async () => {
    onNavidrome('navidrome');
    const E = await fresh();
    await startPlaying(E, [{ ...flac(0), durationMs: 0 }]);
    expect(seekRelayCalls.at(-1)!.map((i) => [idOf(i.uri), i.durationMs, i.offsetMs])).toEqual([['t0', 0, 0]]);
    onNavidrome('gonic');
    const F = await fresh();
    await startPlaying(F, [flac(0)]);
    expect(seekRelayCalls.at(-1)!.map((i) => [idOf(i.uri), i.durationMs, i.offsetMs])).toEqual([['t0', 0, 0]]);
  });

  test('on a server that can\'t start anywhere, a seek from outside is ignored instead of restarting the song', async () => {
    onNavidrome(null);
    const E = await fresh();
    await startPlaying(E, [flac(0)]);
    nat().emit({ currentTime: 30 });
    for (const fn of [...nat().seekSubs]) fn(100_000);
    expect(seeks()).toEqual([]);
    expect(uris()[0]).not.toContain('timeOffset');
    expect(seekRelayCalls.at(-1)!.map((i) => idOf(i.uri))).toEqual(['t0']); // still handed to JS, which ignores it
  });

  test('repeat-one after a seek: the stream starts part-way, so it ends natively and the song loads again from its start', async () => {
    onNavidrome('navidrome');
    const E = await fresh();
    E.player.setRepeat('one');
    await startPlaying(E, [flac(0), flac(1)]);
    expect(nat().loop).toBe('single'); // a stream from the start can loop natively
    E.player.seekTo(140_000);
    expect(uris()[0]).toContain('timeOffset=140');
    expect(nat().loop).toBe('none'); // native would replay only the tail from 140 s
    expect(uris()).toHaveLength(1); // nothing follows, so the song ends instead of moving on
    nat().currentIndex = 0;
    nat().duration = 60;
    nat().emit({ currentTime: 59.9, isPlaying: false });
    nat().emit({ didJustFinish: true });
    expect(current()).toBe('t0');
    expect(S().isPlaying).toBe(true);
    expect(uris()[0]).not.toContain('timeOffset'); // again from the start
    expect(nat().loop).toBe('single'); // and from the start native loops it again
    expect(uris()).toHaveLength(2); // the window is back
    expect(progressStore.getState().positionMs).toBe(0);
  });

  test('repeat-one: turning it on after a seek, or off again, brings the window and the loop in line', async () => {
    onNavidrome('navidrome');
    const E = await fresh();
    await startPlaying(E, [flac(0), flac(1)]);
    E.player.seekTo(100_000);
    E.player.setRepeat('all');
    E.player.setRepeat('one');
    expect(nat().loop).toBe('none');
    expect(nat().ids()).toEqual(['t0']);
    E.player.setRepeat('off');
    expect(nat().ids()).toEqual(['t0', 't1']);
    // Seeking back to the start loads the plain stream, which loops natively again.
    E.player.setRepeat('one');
    E.player.seekTo(0);
    expect(uris()[0]).not.toContain('timeOffset');
    expect(nat().loop).toBe('single');
  });

  test('repeat-all over one seeked song plays it again from its start', async () => {
    onNavidrome('navidrome');
    const E = await fresh();
    E.player.setRepeat('all');
    await startPlaying(E, [flac(0)]);
    E.player.seekTo(150_000);
    expect(uris()[0]).toContain('timeOffset=150');
    nat().emit({ didJustFinish: true });
    expect(current()).toBe('t0');
    expect(uris()[0]).not.toContain('timeOffset');
    expect(progressStore.getState().positionMs).toBe(0);
  });

  test('repeat-all: a seeked song is plain again the next time the queue comes round', async () => {
    onNavidrome('navidrome');
    const E = await fresh();
    E.player.setRepeat('all');
    await startPlaying(E, [flac(0), flac(1)]);
    E.player.seekTo(150_000);
    nat().emit({ currentTime: 2 }); // native is on t0's slot (the reload's skip has landed)
    nat().advance(); // t0 ends, native moves to t1
    expect(current()).toBe('t1');
    expect(uris().some((u) => idOf(u) === 't0' && u.includes('timeOffset'))).toBe(false); // the wrapped slot is plain
    nat().advance(); // t1 ends, native wraps to t0
    expect(current()).toBe('t0');
    expect(progressStore.getState().positionMs).toBe(0);
    expect(uris()[nat().currentIndex]).not.toContain('timeOffset');
  });

  test('an auto-advanced song is in native\'s relay with its length while it is current (Codetta/Navidrome seek bar after a gapless advance)', async () => {
    onNavidrome('navidrome');
    const E = await fresh();
    await startPlaying(E, [flac(0), flac(1), flac(2), flac(3)]);
    for (const expected of ['t1', 't2', 't3']) {
      nat().advance(); // the song ends, native moves to the next slot by itself
      expect(current()).toBe(expected);
      // What native has under its current slot is what the session's seek bar is built from.
      const curUri = uris()[nat().currentIndex]!.split('\n')[0]!;
      const entry = seekRelayCalls.at(-1)!.find((i) => i.uri === curUri);
      expect(entry).toBeDefined();
      expect(entry!.durationMs).toBe(200_000);
      expect(entry!.offsetMs).toBe(0);
    }
  });

  const flavorModule = () => import('../src/core/subsonic-flavor');

  test('a fresh login: once the server says it is Navidrome the song playing gets its length and seek bar, with no restart', async () => {
    const { ensureSubsonicFlavor, flavorStore } = await flavorModule();
    onNavidrome(null); // saved a moment ago: the type has not been asked yet
    flavorStore.setState({ flavor: null, byOffset: false });
    const E = await fresh();
    await startPlaying(E, [flac(0), flac(1)]);
    expect(seekRelayCalls.at(-1)!.map((i) => [idOf(i.uri), i.durationMs])).toEqual([['t0', 0], ['t1', 0]]);
    globalThis.fetch = (async () => Response.json({ 'subsonic-response': { status: 'ok', version: '1.16.1', type: 'navidrome' } })) as typeof fetch;
    await ensureSubsonicFlavor();
    expect(flavorStore.getState().flavor).toBe('navidrome');
    expect(seekRelayCalls.at(-1)!.map((i) => [idOf(i.uri), i.durationMs, i.offsetMs])).toEqual([['t0', 200_000, 0], ['t1', 200_000, 0]]);
    expect(E.player.seekTo(60_000)).toBe(true); // and the seek works
    expect(uris()[0]).toContain('timeOffset=60');
  });

  test('a server that answers the ping without a type is remembered as asked (the guard stays, no second ping)', async () => {
    const { ensureSubsonicFlavor, flavorStore } = await flavorModule();
    onNavidrome(null);
    flavorStore.setState({ flavor: null, byOffset: false });
    let pings = 0;
    globalThis.fetch = (async (url: string | URL | Request) => {
      if (String(url).includes('/ping.view')) pings++;
      return Response.json({ 'subsonic-response': { status: 'ok', version: '1.16.1' } });
    }) as typeof fetch;
    await ensureSubsonicFlavor();
    expect(flavorStore.getState().flavor).toBe('');
    await ensureSubsonicFlavor();
    expect(pings).toBe(1);
  });

  test('a ping that failed leaves the type unasked', async () => {
    const { ensureSubsonicFlavor, flavorStore } = await flavorModule();
    onNavidrome(null);
    flavorStore.setState({ flavor: null, byOffset: false });
    globalThis.fetch = (async () => {
      throw new Error('offline');
    }) as typeof fetch;
    await ensureSubsonicFlavor();
    expect(flavorStore.getState().flavor).toBeNull();
    expect(disk.has('subsonic.flavor')).toBe(false);
  });

  /** A Subsonic server answering ping with `type` and getOpenSubsonicExtensions with `extensions` (a function to answer otherwise). */
  const subsonicServer = (type: string | undefined, extensions: string[] | ((method: string) => Response)) => {
    const asked: string[] = [];
    globalThis.fetch = (async (url: string | URL | Request) => {
      const method = /\/rest\/(\w+)\.view/.exec(String(url))?.[1] ?? '';
      asked.push(method);
      if (method === 'getOpenSubsonicExtensions' && typeof extensions === 'function') return extensions(method);
      const body: Record<string, unknown> = { status: 'ok', version: '1.16.1', ...(type ? { type } : null), openSubsonic: true };
      if (method === 'getOpenSubsonicExtensions') body.openSubsonicExtensions = (extensions as string[]).map((name) => ({ name, versions: [1] }));
      return Response.json({ 'subsonic-response': body });
    }) as typeof fetch;
    return asked;
  };

  test('Codetta: it lists transcodeOffset, so a converted song seeks by reload like on Navidrome (asked once)', async () => {
    const { ensureSubsonicFlavor, flavorStore } = await flavorModule();
    onNavidrome(null);
    flavorStore.setState({ flavor: null, byOffset: false });
    const E = await fresh();
    await startPlaying(E, [flac(0), flac(1)]);
    expect(seekRelayCalls.at(-1)!.map((i) => i.durationMs)).toEqual([0, 0]); // not known yet: no seek bar
    const asked = subsonicServer('codetta', ['apiKeyAuthentication', 'songLyrics', 'transcodeOffset']);
    await ensureSubsonicFlavor();
    expect(flavorStore.getState()).toMatchObject({ flavor: 'codetta', byOffset: true });
    expect(JSON.parse(disk.get('subsonic.flavor')!).ext).toContain('transcodeOffset');
    expect(seekRelayCalls.at(-1)!.map((i) => [idOf(i.uri), i.durationMs])).toEqual([['t0', 200_000], ['t1', 200_000]]);
    expect(E.player.seekTo(60_000)).toBe(true);
    expect(uris()[0]).toContain('timeOffset=60');
    await ensureSubsonicFlavor();
    expect(asked.filter((m) => m === 'ping')).toHaveLength(1);
    expect(asked.filter((m) => m === 'getOpenSubsonicExtensions')).toHaveLength(1);
  });

  test('a Subsonic server that lists no transcodeOffset keeps the guard (and is not asked again)', async () => {
    const { ensureSubsonicFlavor, flavorStore } = await flavorModule();
    onNavidrome(null);
    flavorStore.setState({ flavor: null, byOffset: false });
    const asked = subsonicServer('gonic', ['formPost']);
    await ensureSubsonicFlavor();
    expect(flavorStore.getState()).toMatchObject({ flavor: 'gonic', byOffset: false });
    await ensureSubsonicFlavor();
    expect(asked.filter((m) => m === 'getOpenSubsonicExtensions')).toHaveLength(1);
  });

  test('a server without the extensions call (not found, or an error code) is remembered as listing none', async () => {
    const { ensureSubsonicFlavor, flavorStore } = await flavorModule();
    for (const answer of [() => new Response('nope', { status: 404 }), () => Response.json({ 'subsonic-response': { status: 'failed', version: '1.16.1', error: { code: 70, message: 'unknown' } } })]) {
      disk.delete('subsonic.flavor');
      onNavidrome(null);
      flavorStore.setState({ flavor: null, byOffset: false });
      subsonicServer('airsonic', answer);
      await ensureSubsonicFlavor();
      expect(flavorStore.getState()).toMatchObject({ flavor: 'airsonic', byOffset: false });
      expect(JSON.parse(disk.get('subsonic.flavor')!).ext).toEqual([]);
    }
  });

  test('an extensions call that failed leaves the server unasked: no seek bar, no warning, and the next start asks again', async () => {
    const { ensureSubsonicFlavor, flavorStore } = await flavorModule();
    disk.delete('subsonic.flavor');
    onNavidrome(null);
    flavorStore.setState({ flavor: null, byOffset: false });
    subsonicServer('codetta', () => new Response('down', { status: 502 }));
    await ensureSubsonicFlavor();
    expect(flavorStore.getState()).toMatchObject({ flavor: null, byOffset: false });
    expect(disk.has('subsonic.flavor')).toBe(false);
    const asked = subsonicServer('codetta', ['transcodeOffset']);
    await ensureSubsonicFlavor();
    expect(flavorStore.getState()).toMatchObject({ flavor: 'codetta', byOffset: true });
    expect(asked.filter((m) => m === 'getOpenSubsonicExtensions')).toHaveLength(1);
  });

  test('Navidrome is known from its type alone: no extensions call', async () => {
    const { ensureSubsonicFlavor, flavorStore } = await flavorModule();
    disk.delete('subsonic.flavor');
    onNavidrome(null);
    flavorStore.setState({ flavor: null, byOffset: false });
    const asked = subsonicServer('navidrome', ['transcodeOffset']);
    await ensureSubsonicFlavor();
    expect(flavorStore.getState()).toMatchObject({ flavor: 'navidrome', byOffset: true });
    expect(asked).toContain('ping');
    expect(asked).not.toContain('getOpenSubsonicExtensions');
  });

  test('a type saved before extensions were asked for (not Navidrome) is asked once more', async () => {
    const { ensureSubsonicFlavor, flavorStore, refreshFlavor, subsonicFlavor } = await flavorModule();
    onNavidrome('codetta'); // {base, user, type} without `ext`: what an older build saved
    refreshFlavor();
    expect(subsonicFlavor()).toBeNull();
    expect(flavorStore.getState().byOffset).toBe(false);
    subsonicServer('codetta', ['transcodeOffset']);
    await ensureSubsonicFlavor();
    expect(flavorStore.getState()).toMatchObject({ flavor: 'codetta', byOffset: true });
    onNavidrome('navidrome'); // Navidrome needs no extensions to be complete
    refreshFlavor();
    expect(subsonicFlavor()).toBe('navidrome');
  });

  test('songs ExoPlayer can seek are not relayed', async () => {
    onNavidrome('navidrome', 'original');
    const E = await fresh();
    await startPlaying(E, [flac(0)]);
    expect(seekRelayCalls.at(-1) ?? []).toEqual([]);
  });

  // The relay entry of a song that follows by itself must be there while it is current, at every converting quality.
  for (const quality of ['high', 'normal', 'low'] as const) {
    test(`${quality} quality: every song that follows by itself is in native's relay with its length while it is current`, async () => {
      onNavidrome('navidrome', quality);
      const E = await fresh();
      await startPlaying(E, [flac(0), flac(1), flac(2)]);
      for (const expected of ['t0', 't1', 't2']) {
        expect(current()).toBe(expected);
        const curUri = uris()[nat().currentIndex]!.split('\n')[0]!;
        const entry = seekRelayCalls.at(-1)!.find((i) => i.uri === curUri);
        expect(entry).toMatchObject({ durationMs: 200_000, offsetMs: 0 });
        if (expected !== 't2') nat().advance();
      }
    });
  }

  test('Original: Navidrome serves a plain range-seekable file, so no song is ever relayed, on a transition or after one, and a seek stays native', async () => {
    onNavidrome('navidrome', 'original');
    const E = await fresh();
    await startPlaying(E, [flac(0), flac(1), flac(2)]);
    for (const expected of ['t0', 't1', 't2']) {
      expect(current()).toBe(expected);
      expect(seekRelayCalls.at(-1) ?? []).toEqual([]); // nothing for native to hand to JS: ExoPlayer's own seek and bar stay
      expect(uris()[nat().currentIndex]).not.toContain('maxBitRate');
      if (expected !== 't2') nat().advance();
    }
    expect(E.player.seekTo(100_000)).toBe(true);
    expect(seeks()).toEqual(['seekTo:100']); // native seek, not a reload
    expect(uris()[nat().currentIndex]).not.toContain('timeOffset');
  });

  test('Normal: a song already below the cap is served as it is: not relayed (native seek) next to a converted one that is', async () => {
    onNavidrome('navidrome', 'normal');
    const E = await fresh();
    await startPlaying(E, [{ ...remote(0), bitrate: 128, mimeType: 'audio/mpeg' }, flac(1)]);
    expect(seekRelayCalls.at(-1)!.map((i) => idOf(i.uri))).toEqual(['t1']);
    expect(E.player.seekTo(60_000)).toBe(true);
    expect(seeks()).toEqual(['seekTo:60']); // t0 is the plain file
    nat().advance();
    expect(current()).toBe('t1');
    const curUri = uris()[nat().currentIndex]!.split('\n')[0]!;
    expect(seekRelayCalls.at(-1)!.find((i) => i.uri === curUri)).toMatchObject({ durationMs: 200_000, offsetMs: 0 });
  });

  test('mobile data the user never chose: Normal on Navidrome once it is known to seek by offset, Original while it isn\'t', async () => {
    onNavidrome('navidrome');
    settingsState.streamQualityMobile = null; // never chosen
    settingsState.streamQualityWifi = 'original';
    const E = await fresh();
    const { currentStreamQuality, setNetKind } = await import('../src/core/stream-quality');
    setNetKind('cellular');
    try {
      expect(currentStreamQuality()).toBe('normal');
      await startPlaying(E, [flac(0), flac(1)]);
      expect(uris()[0]).toContain('maxBitRate=160'); // and the stream really is asked at it
      // Another Subsonic server that doesn't say it can start a stream at a second keeps Original.
      disk.set('subsonic.flavor', JSON.stringify({ base: BASE, user: 'demo', type: 'gonic', ext: [] }));
      expect(currentStreamQuality()).toBe('original');
      // Codetta lists the extension.
      disk.set('subsonic.flavor', JSON.stringify({ base: BASE, user: 'demo', type: 'codetta', ext: ['transcodeOffset'] }));
      expect(currentStreamQuality()).toBe('normal');
      // A choice the user made is kept whatever the server.
      settingsState.streamQualityMobile = 'low';
      expect(currentStreamQuality()).toBe('low');
      settingsState.streamQualityMobile = 'original';
      expect(currentStreamQuality()).toBe('original');
    } finally {
      setNetKind('wifi');
    }
  });
});

// --- Sound settings and crossfade -------------------------------------------------------------------------------

describe('sound settings', () => {
  const mine = () => soundCalls.filter((c) => c.p === nat());

  test('with everything off native is told nothing about sound or mixing', async () => {
    const E = await fresh();
    await startPlaying(E, remotes(4));
    E.player.playNext([remote(9)]);
    expect(soundCalls).toEqual([]);
    expect(mixCalls).toEqual([]);
  });

  test('a change reaches the player that is playing, and a new player is told at once', async () => {
    const E = await fresh();
    await startPlaying(E, remotes(3));
    setSound({ speed: 1.5, pitch: 12, skipSilence: true });
    expect(mine().at(-1)).toMatchObject({ speed: 1.5, pitch: 1.4142, skipSilence: true, dsp: null }); // pitch is clamped to +6
    setSound({ eqOn: true, eqId: 'bass-boost', keepPitch: false, pitch: 0 });
    expect(mine().at(-1)).toMatchObject({ speed: 1.5, pitch: 1.5 });
    expect(mine().at(-1)!.dsp).not.toBeNull();
    const told = mine().length;
    setSound({ eqName: 'x' } as never); // nothing the player cares about
    expect(mine()).toHaveLength(told);

    const G = await fresh();
    await startPlaying(G, remotes(2));
    expect(mine()).toHaveLength(1);
    expect(mine()[0]).toMatchObject({ speed: 1.5, skipSilence: true });
    setSound({ ...DEFAULT_SOUND });
    expect(mine().at(-1)).toMatchObject({ speed: 1, pitch: 1, skipSilence: false, dsp: null });
  });

  const planned = () => mixCalls.filter((c) => c.p === nat()).at(-1)!.plan.map((x) => `${idOf(x.from)}>${idOf(x.to)}:${x.ms}`);
  /** Songs of different albums. */
  const singles = (n: number) => Array.from({ length: n }, (_, i): AppTrack => ({ ...remote(i), album: `Album ${i}`, albumId: `al${i}` }));

  test('every pair of window slots that should mix is planned before native can reach it', async () => {
    setSound({ crossfadeSec: 6 });
    const E = await fresh();
    await startPlaying(E, singles(3));
    expect(planned()).toEqual(['t0>t1:6000', 't1>t2:6000']);
    nat().advance();
    expect(current()).toBe('t1');
    E.player.playNext([{ ...remote(9), album: 'Other', albumId: 'other' }]);
    expect(planned()).toContain('t1>t9:6000');
    setSound({ crossfadeSec: 0 });
    expect(planned()).toEqual([]);
  });

  test('an album in order stays gapless unless asked otherwise; repeat one and "end of song" plan nothing', async () => {
    setSound({ crossfadeSec: 6 });
    const album = remotes(3).map((t, i) => ({ ...t, trackNumber: i + 1 }));
    const E = await fresh();
    await startPlaying(E, album);
    expect(mixCalls.filter((c) => c.p === nat() && c.plan.length)).toEqual([]);
    setSound({ albumGapless: false });
    expect(planned()).toEqual(['t0>t1:6000', 't1>t2:6000']);
    E.player.sleepAtEndOfSong();
    expect(planned()).toEqual([]);
    E.player.cancelSleep();
    expect(planned()).toEqual(['t0>t1:6000', 't1>t2:6000']);
  });

  test('a converted stream that cannot be sought is not mixed out of', async () => {
    settingsState.serverKind = 'subsonic';
    subsonicLogin = { user: 'u', t: 't', s: 's' };
    settingsState.streamQualityWifi = 'low';
    setSound({ crossfadeSec: 6 });
    const E = await fresh();
    await startPlaying(E, singles(3).map((t) => ({ ...t, sizeBytes: 8_000_000, streamUri: `${BASE}/rest/stream?id=${t.id}&maxBitRate=96` })));
    expect(mixCalls.filter((c) => c.p === nat() && c.plan.length)).toEqual([]);
  });

  test('a mix is native moving to the next song early: JS follows it like any gapless advance', async () => {
    setSound({ crossfadeSec: 12 });
    const E = await fresh();
    await startPlaying(E, singles(4));
    const sent = batches.length;
    nat().currentTime = 188;
    nat().emit();
    nat().advance(); // native started the mix 12 s before the end
    expect(current()).toBe('t1');
    expect(progressStore.getState().positionMs).toBe(0);
    expect(S().isPlaying).toBe(true);
    expect(ops(sent).some((e) => e.op === 'clear' || e.op === 'skipTo')).toBe(false);
  });

  describe('while a mix fades a song out', () => {
    /** t0 (200 s) starts mixing into t1 eight seconds before its end; native reports the song it fades out. */
    const mixing = async () => {
      setSound({ crossfadeSec: 8 });
      const E = await fresh();
      await startPlaying(E, singles(4));
      nat().currentTime = 191.9;
      nat().emit();
      const uri = nat().slots[nat().currentIndex]!.uri;
      const mix = (position: number) => ({ mix: { uri, position, duration: 200 } });
      nat().currentIndex++;
      nat().currentTime = 0;
      nat().emit(mix(192));
      return { E, mix };
    };
    const shownMs = () => progressStore.getState().positionMs;

    test('the screen stays on it until it is over, then moves to where the next one is', async () => {
      const { mix } = await mixing();
      expect([current(), S().index, S().mixingInto?.key]).toEqual(['t0', 0, 'r:t1']);
      expect(shownMs()).toBe(192_000);
      nat().currentTime = 7.5;
      nat().emit(mix(199.5));
      expect(current()).toBe('t0');
      expect(progressStore.getState()).toEqual({ positionMs: 199_500, durationMs: 200_000 });
      nat().currentTime = 8;
      nat().emit();
      expect([current(), S().index, S().mixingInto]).toEqual(['t1', 1, null]);
      expect(shownMs()).toBe(8_000);
    });

    test('Next shows the song that is fading in, without skipping it', async () => {
      const { E, mix } = await mixing();
      const calls = nat().calls.length;
      E.player.next();
      expect(current()).toBe('t1');
      expect(nat().calls.slice(calls)).not.toContain('next');
      nat().currentTime = 1;
      nat().emit(mix(193));
      expect(current()).toBe('t1');
      expect(shownMs()).toBe(1_000);
    });

    test('Previous and the seek bar act on the song on screen', async () => {
      const a = await mixing();
      a.E.player.previous();
      expect([current(), shownMs(), S().mixingInto]).toEqual(['t0', 0, null]);
      const b = await mixing();
      b.E.player.seekTo(60_000);
      expect([current(), shownMs()]).toEqual(['t0', 60_000]);
    });

    test('a queue edit keeps it on screen; removing it moves on', async () => {
      const { E } = await mixing();
      E.player.addToQueue([remote(9)]);
      expect([current(), S().index]).toEqual(['t0', 0]);
      E.player.removeFromQueue(0);
      expect([current(), S().index]).toEqual(['t1', 0]);
    });
  });

  test('the iPhone player has no sound hooks and plans no mix', async () => {
    reactNativeStub.Platform.OS = 'ios';
    try {
      setSound({ crossfadeSec: 6 });
      const E = await fresh();
      await startPlaying(E, singles(3));
      expect(mixCalls).toEqual([]);
    } finally {
      reactNativeStub.Platform.OS = 'android';
    }
  });
});

test('radio starts on the seed and refills from a small device library with ordinary autoplay off', async () => {
  const engine = await boot();
  localLibrary = [local(1), local(2), local(3)];
  engine.player.playTracks([local(1)], 0, { radio: true });
  await flush();
  expect(current()).toBe('t1');
  expect(new Set(keys())).toEqual(new Set(['t1', 't2', 't3']));
  engine.player.jumpTo(1);
  await flush();
  engine.player.jumpTo(2);
  await flush();
  expect(S().queue[3]).toBeDefined();
  expect(S().queue[3]?.key).not.toBe(S().current?.key);
});

test('room transport relays commands and preserves the personal queue and sound settings', async () => {
  const E = await fresh();
  const tracks = remotes(2);
  await startPlaying(E, tracks);
  soundStore.setState({ speed: 1.25, skipSilence: true });
  const actions: string[] = [];
  E.roomPlayback.enter((action) => actions.push(action.type));
  E.roomPlayback.queue([remote(4)], 0, 500, true);
  E.player.next();
  E.player.pause();
  expect(actions).toEqual(['next', 'pause']);
  expect(soundCalls.at(-1)).toMatchObject({ speed: 1, skipSilence: false });
  E.roomPlayback.leave();
  expect(playerStore.getState().queue.map((track) => track.id)).toEqual(tracks.map((track) => track.id));
  expect(soundCalls.at(-1)).toMatchObject({ speed: 1.25, skipSilence: true });
});
