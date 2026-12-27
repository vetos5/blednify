import { AppState, Platform } from 'react-native';
import { create } from 'zustand';

import { soundStore } from '../sound';
import { hasUsbSound } from '../usb-sound';
import { apiGet, type ApiHealth, type ApiTrack } from '../api';
import { castInUse } from '../player/cast';
import { roomPlayback } from '../player/engine';
import { playerStore, progressStore } from '../player/store';
import { onServerRouteChange, serverFetchOnce, serverRequestUrl } from '../server-route';
import { getServerBase, kv, settingsStore } from '../settings';
import { fromApiTrack } from '../tracks';
import { syncWebSession } from '../web-session';
import type { AppTrack } from '../types';
import { clockOffset, driftCorrection, roomPosition, ROOMS_VERSION, type ClockSample, type RoomAction, type Snapshot } from './rooms-pure';

const NAME = 'rooms.name';
const NUDGE = 'rooms.nudge';
const RESUME = 'rooms.resume';
const PROTOCOL = 'blednify-rooms-v1';
const MAX_CORRECTION_INTERVAL = 500;
type Intent = { type: 'create' | 'join' | 'resume'; code?: string; name?: string; resume?: string };
type View = { snapshot: Snapshot | null; id: string; busy: boolean; error: string; nudge: number; localPaused: boolean };
export const roomStore = create<View>(() => ({
  snapshot: null, id: '', busy: false, error: '', nudge: kv.getNumber(NUDGE) ?? 0, localPaused: false,
}));
export const roomName = () => kv.getString(NAME) ?? '';

let socket: WebSocket | undefined;
let generation = 0;
let intent: Intent | undefined;
let reconnect: ReturnType<typeof setTimeout> | undefined;
let start: ReturnType<typeof setTimeout> | undefined;
let heartbeat: ReturnType<typeof setInterval> | undefined;
let lastReply = 0;
let retry = 0;
let samples: ClockSample[] = [];
let hasState = false;
let finishedRevision = -1;
let applied: Snapshot | undefined;
let applySerial = 0;
let localStarted = false;
let initial: { ids: (string | null)[]; index: number; positionMs: number; playing: boolean } | undefined;
const tracks = new Map<string, AppTrack>();

function send(message: object) {
  if (socket?.readyState !== WebSocket.OPEN) return false;
  socket.send(JSON.stringify(message));
  return true;
}

function error(message: string) {
  roomStore.setState({ error: message });
}

function resetConnection() {
  generation++;
  if (reconnect) clearTimeout(reconnect);
  if (start) clearTimeout(start);
  if (heartbeat) clearInterval(heartbeat);
  const old = socket;
  socket = undefined;
  old?.close();
}

export function leaveRoom(message = '') {
  send({ type: 'leave' });
  resetConnection();
  applySerial++;
  intent = undefined;
  applied = undefined;
  initial = undefined;
  hasState = false;
  finishedRevision = -1;
  localStarted = false;
  tracks.clear();
  kv.remove(RESUME);
  roomPlayback.leave();
  roomStore.setState({ snapshot: null, id: '', busy: false, error: message, localPaused: false });
}

export function openRoom(type: 'join' | 'create', name: string, code = '') {
  if (castInUse()) return error('Stop casting before starting or joining a listening room.');
  name = name.trim();
  code = code.trim().toUpperCase();
  if (name.length > 40) return error('That name is too long');
  if (type === 'join' && !/^[A-F0-9]{6}$/.test(code)) return error('Enter the six-character room code');
  const player = playerStore.getState();
  if (type === 'create' && player.current?.origin === 'local') return error('Local-only songs can’t be shared. Play a server song first.');
  leaveRoom();
  if (type === 'create') {
    const queue = player.queue.slice(0, player.autoFrom);
    const shared = queue.filter((t) => t.origin === 'remote');
    if (player.current && shared.length) {
      const current = queue.slice(0, player.index).filter((t) => t.origin === 'remote').length;
      const first = Math.max(0, current - 99);
      initial = {
        ids: shared.slice(first, first + 100).map((t) => t.id),
        index: current - first, positionMs: roomPlayback.position(), playing: player.isPlaying,
      };
    }
  }
  retry = 0;
  kv.set(NAME, name);
  // The name is optional. "Guest" rather than nothing: servers from before that need one.
  intent = { type, name: name || 'Guest', code };
  void connect();
}

async function connect() {
  if (!intent) return;
  resetConnection();
  const attempt = generation;
  const base = getServerBase();
  const { accessToken, serverKind } = settingsStore.getState();
  roomStore.setState({ busy: true, error: '' });
  try {
    if (!base || serverKind !== 'blednify') throw new Error('Connect to a Blednify server first');
    const health = await apiGet<ApiHealth & { roomsVersion?: number }>(base, '/api/health');
    if (attempt !== generation) return;
    if (health.name !== 'blednify' || health.roomsVersion !== ROOMS_VERSION) return leaveRoom('Update your server to use Listen together');
    const url = new URL(serverRequestUrl(base + '/api/rooms/socket'));
    const protocols = [PROTOCOL];
    const cookie = Platform.OS === 'web' && typeof location !== 'undefined' && url.origin === location.origin;
    if (cookie) await syncWebSession();
    else {
      const headers = accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const response = await serverFetchOnce(base + '/api/rooms/ticket', { method: 'POST', headers, signal: controller.signal })
        .finally(() => clearTimeout(timeout));
      if (!response.ok) throw new Error(response.status === 401 ? 'Check your server access token' : 'Could not get a room ticket');
      const { ticket } = await response.json() as { ticket: string };
      protocols.push(`ticket.${ticket}`);
    }
    if (attempt !== generation) return;
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(url.toString(), protocols);
    socket = ws;
    samples = [];
    const openTimeout = setTimeout(() => { if (socket === ws && ws.readyState === WebSocket.CONNECTING) ws.close(); }, 9000);
    ws.onopen = () => {
      clearTimeout(openTimeout);
      if (socket !== ws || !intent) return;
      lastReply = Date.now();
      send({ type: 'ping', sent: lastReply });
      send(intent);
      for (const delay of [100, 240, 450, 750]) {
        setTimeout(() => { if (socket === ws) send({ type: 'ping', sent: Date.now() }); }, delay);
      }
      heartbeat = setInterval(() => {
        if (Date.now() - lastReply > 28_000) ws.close();
        else send({ type: 'ping', sent: Date.now() });
      }, 10_000);
    };
    ws.onclose = (event) => {
      clearTimeout(openTimeout);
      if (socket !== ws) return;
      if (event.code === 4001) return leaveRoom('This room was opened on another page');
      reconnectAfterDrop('Connection to the room dropped');
    };
    ws.onmessage = (event) => {
      if (socket !== ws) return;
      try {
        const frame = JSON.parse(String(event.data));
        lastReply = Date.now();
        if (frame.type === 'pong') {
          samples = [...samples.slice(-11), { sent: frame.sent, received: lastReply, server: frame.now }];
        } else if (frame.type === 'joined') {
          roomStore.setState({ id: frame.id });
          intent = { type: 'resume', resume: frame.resume, code: intent?.code };
        } else if (frame.type === 'ended') {
          leaveRoom(frame.message);
        } else if (frame.type === 'error') {
          if (!hasState) leaveRoom(frame.message);
          else error(frame.message);
        } else if (frame.type === 'state') {
          void receive(frame as Snapshot);
        }
      } catch {
        leaveRoom('Invalid response from the room server');
      }
    };
  } catch (e) {
    if (attempt === generation) reconnectAfterDrop(e instanceof Error ? e.message : 'Could not connect to the room');
  }
}

function reconnectAfterDrop(message: string) {
  resetConnection();
  if (intent?.type !== 'resume' || !intent.code) return leaveRoom(message);
  roomStore.setState({ error: 'Reconnecting to the room…', busy: true });
  reconnect = setTimeout(() => void connect(), Math.min(12_000, 800 * 2 ** retry++));
}

const now = () => Date.now() + clockOffset(samples);

async function receive(snapshot: Snapshot) {
  if (!intent || intent.type !== 'resume') return;
  const serial = ++applySerial;
  const stamp = generation;
  intent.code = snapshot.code;
  retry = 0;
  kv.set(RESUME, JSON.stringify({ base: getServerBase(), intent }));
  roomStore.setState({ snapshot, busy: false, error: '' });
  if (!hasState) {
    roomPlayback.enter(controlRoom);
    hasState = true;
  }
  if (initial) {
    const seed = initial;
    initial = undefined;
    send({ type: 'edit', revision: snapshot.state.revision, queue: seed.ids, index: seed.index, playing: seed.playing, positionMs: seed.positionMs });
  }
  const { state } = snapshot;
  const base = getServerBase();
  const missing = [...new Set(state.queue.filter((e) => !tracks.has(e.id)).map((e) => e.id))];
  try {
    if (missing.length) {
      const { items } = await apiGet<{ items: ApiTrack[] }>(base, '/api/tracks/lookup?ids=' + missing.join(','));
      if (stamp !== generation || serial !== applySerial) return;
      for (const item of items) tracks.set(item.id, fromApiTrack(item, base));
    }
    if (state.queue.some((e) => !tracks.has(e.id))) {
      roomPlayback.pause();
      return error('A room song is no longer on the server');
    }
    const previous = applied?.state;
    const replacement = (previous?.queue[previous.index]?.id ?? null) !== (state.queue[state.index]?.id ?? null) ||
      (previous?.index !== state.index && previous?.at !== state.at);
    const changed = !previous || previous.at !== state.at || previous.positionMs !== state.positionMs ||
      previous.playing !== state.playing || replacement;
    const queueChanged = !previous || previous.index !== state.index ||
      JSON.stringify(previous.queue) !== JSON.stringify(state.queue);
    applied = snapshot;
    const target = roomPosition(state, now(), roomStore.getState().nudge);
    if (queueChanged) roomPlayback.queue(state.queue.map((e) => tracks.get(e.id)!), state.index, target, replacement);
    if (changed) {
      localStarted = false;
      finishedRevision = -1;
      roomPlayback.pause();
      roomPlayback.rate(1);
      if (!replacement && state.index >= 0) roomPlayback.seek(target);
    }
    scheduleStart();
  } catch (e) {
    if (generation === stamp && serial === applySerial) error(e instanceof Error ? e.message : 'Could not load room songs');
  }
}

function scheduleStart() {
  if (start) clearTimeout(start);
  const state = applied?.state;
  if (!state?.playing || localStarted || roomStore.getState().localPaused) return;
  const delay = state.at - now() - roomStore.getState().nudge;
  if (delay > 8) {
    start = setTimeout(scheduleStart, delay);
    return;
  }
  localStarted = true;
  // Preloaded players are already at the anchor. Late joiners and resumed clients need the current place.
  const target = roomPosition(state, now(), roomStore.getState().nudge);
  if (Math.abs(roomPlayback.position() - target) >= 40) roomPlayback.seek(target);
  roomPlayback.play();
}

function correct() {
  const state = applied?.state;
  if (!state?.playing || !localStarted || roomStore.getState().localPaused || !roomPlayback.loaded()) return;
  const player = playerStore.getState();
  if (!player.isPlaying || player.isBuffering) return;
  const duration = player.current?.durationMs ?? 0;
  const target = duration > 0 ? Math.min(duration, roomPosition(state, now(), roomStore.getState().nudge)) : roomPosition(state, now());
  const seekOnly = hasUsbSound && soundStore.getState().bitPerfectUsb;
  const correction = driftCorrection(target - roomPlayback.position(), roomPlayback.seekable(), seekOnly);
  if (correction.seek) roomPlayback.seek(target);
  if (!seekOnly) roomPlayback.rate(correction.rate);
}

export function setRoomNudge(value: number) {
  const nudge = Math.min(500, Math.max(-500, value));
  kv.set(NUDGE, nudge);
  roomStore.setState({ nudge });
  scheduleStart();
  correct();
}

export function roomCommand(command: object) {
  const snapshot = roomStore.getState().snapshot;
  if (!snapshot || !send({ ...command, revision: snapshot.state.revision })) error('Reconnecting to the room…');
}

function controlRoom(action: RoomAction) {
  const { snapshot, id, localPaused } = roomStore.getState();
  if (!snapshot) return;
  const { state, host, everyone } = snapshot;
  const type = action.type;
  if (type === 'localPause') {
    roomStore.setState({ localPaused: true });
    localStarted = false;
    roomPlayback.pause();
    return;
  }
  if ((localPaused || (state.playing && !roomPlayback.active())) && (type === 'play' || type === 'toggle')) {
    roomStore.setState({ localPaused: false });
    localStarted = false;
    scheduleStart();
    return;
  }
  if ((type === 'play' && state.playing) || (type === 'pause' && !state.playing)) return;
  if (type === 'finish') {
    if (id === host && state.playing && applied?.state === state && finishedRevision !== state.revision) {
      finishedRevision = state.revision;
      roomCommand({ type: 'finish' });
    }
    return;
  }
  if (!everyone && id !== host) return error('Only the host can control playback');
  if (type === 'unsupported') return error('Shuffle and repeat are paused while listening together');
  if (state.index < 0 && !('ids' in action)) return;
  const queue: (number | string | null)[] = state.queue.map((_, i) => i);
  let index = state.index;
  let playing = state.playing;
  if ('ids' in action) {
    if (action.ids.some((track) => !track)) return error('Local-only songs can’t be shared');
    if (!action.ids.length) return;
    if (type === 'replace') {
      queue.splice(0, queue.length, ...action.ids);
      index = Math.min(action.ids.length - 1, Math.max(0, action.index ?? 0));
      playing = true;
    } else {
      queue.splice(type === 'insert' ? index + 1 : queue.length, 0, ...action.ids);
      if (index < 0) index = 0;
    }
  } else if (type === 'remove' || type === 'move') {
    if (type === 'remove') queue.splice(action.index, 1);
    else if (action.type === 'move') queue.splice(action.to, 0, ...queue.splice(action.from, 1));
    index = queue.includes(index) ? queue.indexOf(index) : Math.min(index, queue.length - 1);
  } else {
    const currentPosition = id === host && roomPlayback.loaded() && !localPaused && localStarted
      ? roomPlayback.position() : roomPosition(state, now());
    let positionMs = currentPosition;
    if (type === 'seek') positionMs = action.ms;
    if (type === 'play' || type === 'pause' || type === 'toggle') playing = type === 'toggle' ? !playing : type === 'play';
    const duration = playerStore.getState().current?.durationMs ?? 0;
    if (playing && !state.playing && duration > 0 && positionMs >= duration - 100 && type !== 'seek') positionMs = 0;
    if (type === 'previous' && positionMs > 3000) positionMs = 0;
    else if (type === 'next' || type === 'previous' || type === 'jump') {
      index = type === 'jump' ? action.index : index + (type === 'next' ? 1 : -1);
      positionMs = 0;
      playing = true;
    }
    if (index >= 0 && index < queue.length) roomCommand({ type: 'transport', index, playing, positionMs });
    return;
  }
  if (queue.length > 100) return error('A room can hold up to 100 songs');
  roomCommand({ type: 'edit', queue, index, playing });
}

let correctionTimer: ReturnType<typeof setInterval> | undefined;
let unsubscribeProgress: (() => void) | undefined;
let lastCorrectionAt = 0;
roomStore.subscribe((view, prev) => {
  if (view.snapshot && !prev.snapshot) {
    correctionTimer = setInterval(correct, MAX_CORRECTION_INTERVAL);
    unsubscribeProgress = progressStore.subscribe(() => {
      if (AppState.currentState === 'active' || Date.now() - lastCorrectionAt < MAX_CORRECTION_INTERVAL) return;
      lastCorrectionAt = Date.now();
      correct();
    });
  }
  if (!view.snapshot && correctionTimer) {
    clearInterval(correctionTimer);
    correctionTimer = undefined;
    unsubscribeProgress?.();
    unsubscribeProgress = undefined;
  }
});
AppState.addEventListener('change', (state) => {
  if (state !== 'active' || !intent) return;
  if (!socket || Date.now() - lastReply > 20_000) void connect();
  else send({ type: 'ping', sent: Date.now() });
  scheduleStart();
  correct();
});
onServerRouteChange(() => { if (intent) void connect(); });
settingsStore.subscribe((next, prev) => {
  if (intent && (next.serverUrl !== prev.serverUrl || next.serverKind !== prev.serverKind || next.accessToken !== prev.accessToken)) leaveRoom();
});

export function restoreRoom() {
  if (intent || castInUse()) return;
  try {
    const saved = JSON.parse(kv.getString(RESUME) ?? 'null');
    if (saved?.base !== getServerBase() || saved?.intent?.type !== 'resume') return;
    intent = saved.intent;
    void connect();
  } catch {
    kv.remove(RESUME);
  }
}
