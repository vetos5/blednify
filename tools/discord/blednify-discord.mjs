#!/usr/bin/env node
// Shows what your phone plays in Blednify as your Discord status. Runs on the computer where Discord is open and talks to
// it over Discord's own local socket: no Discord login, password or token. See README.md beside this file.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Public id of the Discord application whose name shows in the status. Not a secret; --app-id replaces it. */
const APP_ID = '';
const POLL_MS = 5_000;
const LISTENING = 2;
/** Show the song, not the app's name, in the member list. */
const SHOW_DETAILS = 2;
const OP = { handshake: 0, frame: 1, close: 2, ping: 3, pong: 4 };

/** `https://music.example.com#<status key>` as the app shows it. */
export function parseCode(code) {
  const m = /^(https?:\/\/[^\s#?]+)#([A-Za-z0-9_-]{32,64})$/.exec(String(code ?? '').trim());
  return m ? { server: m[1].replace(/\/+$/, ''), key: m[2] } : null;
}

export function encode(op, payload) {
  const body = Buffer.from(JSON.stringify(payload));
  const head = Buffer.alloc(8);
  head.writeUInt32LE(op, 0);
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

/** Takes whole frames off the front of `buffer`. */
export function decode(buffer) {
  const frames = [];
  while (buffer.length >= 8) {
    const end = 8 + buffer.readUInt32LE(4);
    if (buffer.length < end) break;
    let data = null;
    try {
      data = JSON.parse(buffer.subarray(8, end).toString());
    } catch {
      // An unreadable frame is skipped; the length still says where the next one starts.
    }
    frames.push({ op: buffer.readUInt32LE(0), data });
    buffer = buffer.subarray(end);
  }
  return { frames, rest: buffer };
}

/** Discord refuses fields shorter than 2 or longer than 128 characters. */
const field = (s) => {
  const chars = [...s];
  return chars.length > 128 ? `${chars.slice(0, 127).join('')}…` : s.padEnd(2, '​');
};

export function activityOf(playing, now = Date.now()) {
  if (!playing) return null;
  const start = now - playing.positionMs;
  return {
    type: LISTENING,
    status_display_type: SHOW_DETAILS,
    details: field(playing.title),
    state: field(playing.artist),
    timestamps: { start, end: start + playing.durationMs },
    instance: false,
  };
}

/** True when Discord has to be told: another song, stopped, or sought by more than the polling is off anyway. */
export function changed(before, after) {
  if (!before || !after) return before !== after;
  return before.details !== after.details || before.state !== after.state || Math.abs(before.timestamps.start - after.timestamps.start) > 3_000;
}

export function socketPaths(env = process.env, platform = process.platform) {
  const ids = Array.from({ length: 10 }, (_, i) => `discord-ipc-${i}`);
  if (platform === 'win32') return ids.map((id) => `\\\\?\\pipe\\${id}`);
  const base = env.XDG_RUNTIME_DIR || env.TMPDIR || env.TMP || env.TEMP || '/tmp';
  // The Flatpak and Snap builds keep their socket in a folder of their own.
  const dirs = [base, join(base, 'app/com.discordapp.Discord'), join(base, 'snap.discord')];
  return dirs.flatMap((dir) => ids.map((id) => join(dir, id)));
}

const open = (path) =>
  new Promise((resolve) => {
    const s = connect(path);
    s.once('connect', () => resolve(s));
    s.once('error', () => resolve(null));
  });

/** A connection Discord has accepted, or null when it is not running. Throws when it refuses the application id. */
export async function connectDiscord(appId, paths = socketPaths()) {
  for (const path of paths) {
    const socket = await open(path);
    if (!socket) continue;
    let rest = Buffer.alloc(0);
    let nonce = 0;
    const link = { closed: false, close: () => socket.destroy() };
    const ready = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Discord did not answer')), 10_000);
      socket.on('close', () => {
        link.closed = true;
        clearTimeout(timer);
        resolve(false);
      });
      socket.on('error', () => {});
      socket.on('data', (chunk) => {
        const got = decode(Buffer.concat([rest, chunk]));
        rest = got.rest;
        for (const { op, data } of got.frames) {
          if (op === OP.ping) socket.write(encode(OP.pong, data));
          else if (op === OP.close) reject(new Error(`Discord refused: ${data?.message ?? 'closed'}`));
          else if (data?.evt === 'READY') {
            clearTimeout(timer);
            resolve(true);
          } else if (data?.evt === 'ERROR') console.error(`Discord: ${data.data?.message ?? 'error'}`);
        }
      });
    });
    socket.write(encode(OP.handshake, { v: 1, client_id: appId }));
    link.show = (activity) =>
      socket.write(encode(OP.frame, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity }, nonce: String(++nonce) }));
    try {
      if (await ready) return link;
    } catch (e) {
      socket.destroy();
      throw e;
    }
  }
  return null;
}

/** The first of the devices that plays; null when none does. Throws only when none of them could be asked. */
export async function readAny(sources) {
  const answers = await Promise.allSettled(sources.map(readPlaying));
  const song = answers.find((a) => a.value)?.value;
  if (song) return song;
  if (answers.every((a) => a.status === 'rejected')) throw answers[0].reason;
  return null;
}

async function readPlaying({ server, key }) {
  const res = await fetch(`${server}/api/now-playing`, { headers: { 'X-Status-Key': key }, signal: AbortSignal.timeout(10_000) });
  if (res.status === 404) throw new Error('This server is too old for Discord status. Update it.');
  if (!res.ok) throw new Error(`The server answered ${res.status}`);
  return (await res.json()).playing;
}

/** Runs until `signal` aborts. Discord and the server may both come and go. */
export async function run(sources, appId, { signal, paths, pollMs = POLL_MS, log = console.log } = {}) {
  let discord = null;
  let shown = null;
  let said = '';
  const say = (line) => line !== said && log((said = line));
  while (!signal?.aborted) {
    let playing;
    try {
      playing = await readAny(sources);
    } catch (e) {
      // Keep what Discord shows through a short hiccup: it ends with the song by itself.
      say(e.name === 'TimeoutError' || e instanceof TypeError ? 'The server cannot be reached; trying again.' : e.message);
    }
    if (playing !== undefined) {
      if (discord?.closed) discord = shown = null;
      const next = activityOf(playing);
      if (next && !discord) discord = await connectDiscord(appId, paths);
      if (next && !discord) say('Waiting for Discord to start.');
      else if (discord && changed(shown, next)) {
        discord.show(next);
        shown = next;
        say(next ? `Playing: ${playing.title} – ${playing.artist}` : 'Nothing is playing.');
      } else if (!next) say('Nothing is playing.');
    }
    await new Promise((resolve) => {
      const timer = setTimeout(done, pollMs);
      function done() {
        clearTimeout(timer);
        signal?.removeEventListener('abort', done);
        resolve();
      }
      signal?.addEventListener('abort', done);
    });
  }
  // Discord drops the status of a program that hangs up.
  discord?.close();
}

const CONFIG = join(process.env.APPDATA || process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'blednify-discord.json');

async function main(args) {
  const at = args.indexOf('--app-id');
  const givenId = at >= 0 ? args.splice(at, 2)[1] : undefined;
  let saved = {};
  try {
    saved = JSON.parse(readFileSync(CONFIG, 'utf8'));
  } catch {
    // First run.
  }
  const codes = args.length ? args : (saved.codes ?? []);
  const appId = givenId ?? saved.appId ?? APP_ID;
  const sources = codes.map(parseCode);
  if (!sources.length || sources.includes(null)) {
    console.error('Usage: node blednify-discord.mjs "<code from the app>" ["<code of another device>"…] [--app-id <Discord application id>]\nThe code is in Blednify under Settings → Stats and scrobbling → Discord. It is saved for the next start.');
    process.exit(2);
  }
  if (!/^\d{15,22}$/.test(appId)) {
    console.error('A Discord application id is needed: see tools/discord/README.md, then add --app-id <id>.');
    process.exit(2);
  }
  mkdirSync(dirname(CONFIG), { recursive: true });
  writeFileSync(CONFIG, JSON.stringify({ codes, ...(appId === APP_ID ? {} : { appId }) }), { mode: 0o600 });
  const stop = new AbortController();
  for (const s of ['SIGINT', 'SIGTERM']) process.once(s, () => stop.abort());
  await run(sources, appId, { signal: stop.signal });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
