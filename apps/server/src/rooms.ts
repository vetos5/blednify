import { randomBytes } from "node:crypto";
import type { ServerWebSocket, WebSocketHandler } from "bun";

export const ROOMS_VERSION = 1;
export const ROOM_LIMITS = { rooms: 64, members: 16, queue: 100, bytes: 8192, connections: 256 };
const EXPIRY = 5 * 60_000;
const START_DELAY = 1100;
const secret = () => randomBytes(24).toString("base64url");
type Entry = { id: string; addedBy: string };
type State = { queue: Entry[]; index: number; positionMs: number; at: number; playing: boolean; revision: number };
type Member = { id: string; name: string; resume: string; socket?: Socket; expires: number };
type Room = { code: string; members: Map<string, Member>; host: string; everyone: boolean; state: State; expires: number; advance?: ReturnType<typeof setTimeout> };
export type RoomConnection = { room?: Room; member?: Member; budget: number; last: number; opened: number };
type Socket = ServerWebSocket<RoomConnection>;

const GUEST = "Guest";

function guestName(room: Room): string {
  const taken = new Set([...room.members.values()].map((m) => m.name));
  let name = GUEST;
  for (let n = 2; taken.has(name); n++) name = `${GUEST} ${n}`;
  return name;
}

export function createRooms(trackDuration: (id: string) => number | undefined) {
  const rooms = new Map<string, Room>();
  const sockets = new Set<Socket>();
  const tickets = new Map<string, number>();
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  const send = (ws: Socket, value: object) => {
    if (ws.send(JSON.stringify(value)) === -1) ws.close(1013, "Slow connection");
  };
  const error = (ws: Socket, message: string) => send(ws, { type: "error", message });
  const snapshot = (room: Room) => ({
    type: "state", code: room.code, host: room.host, everyone: room.everyone, state: room.state,
    members: [...room.members.values()].filter((m) => m.socket).map(({ id, name }) => ({ id, name })),
  });
  const broadcast = (room: Room) => {
    const frame = snapshot(room);
    for (const m of room.members.values()) if (m.socket) send(m.socket, frame);
  };
  function detach(ws: Socket, forget: boolean) {
    const { room, member } = ws.data;
    if (!room || !member || member.socket !== ws) return;
    ws.data.room = undefined;
    ws.data.member = undefined;
    member.socket = undefined;
    member.expires = Date.now() + EXPIRY;
    if (forget) room.members.delete(member.resume);
    const remaining = [...room.members.values()].filter((m) => m.socket);
    if (member.id === room.host && remaining.length) room.host = remaining[0]!.id;
    if (!remaining.length) room.expires = Date.now() + EXPIRY;
    broadcast(room);
  }
  function sweep(now: number) {
    for (const [key, until] of tickets) if (until <= now) tickets.delete(key);
    for (const [code, room] of rooms) {
      if (room.expires <= now && ![...room.members.values()].some((m) => m.socket)) {
        if (room.advance) clearTimeout(room.advance);
        rooms.delete(code);
      }
      else for (const [key, m] of room.members) if (!m.socket && m.expires <= now) room.members.delete(key);
    }
  }
  function enter(ws: Socket, room: Room, member: Member) {
    const previous = member.socket;
    if (![...room.members.values()].some((m) => m.socket)) room.host = member.id;
    member.socket = ws;
    ws.data.room = room;
    ws.data.member = member;
    previous?.close(4001, "Reconnected");
    send(ws, { type: "joined", id: member.id, resume: member.resume });
    broadcast(room);
  }

  function scheduleAdvance(room: Room) {
    if (room.advance) clearTimeout(room.advance);
    const state = room.state;
    const duration = trackDuration(state.queue[state.index]?.id ?? "");
    if (!state.playing || !duration) return;
    // The host normally reports the native end first. Preserve the timeline if that device is asleep or buffering.
    const delay = Math.max(0, state.at + duration - state.positionMs + 1200 - Date.now());
    room.advance = setTimeout(() => {
      const current = room.state;
      const playing = current.index + 1 < current.queue.length;
      room.state = { ...current, index: current.index + Number(playing), playing,
        positionMs: playing ? 0 : duration, at: Date.now() + (playing ? START_DELAY : 0), revision: current.revision + 1 };
      broadcast(room);
      scheduleAdvance(room);
    }, Math.min(delay, 2_147_483_647));
    room.advance.unref();
  }

  function ensureHeartbeat() {
    if (heartbeat) return;
    heartbeat = setInterval(() => {
      const now = Date.now();
      sweep(now);
      for (const ws of sockets) {
        if (!ws.data.room && now - ws.data.opened > 30_000) ws.close(1008, "Join timed out");
        else ws.ping();
      }
      if (!sockets.size && !rooms.size && !tickets.size && heartbeat) {
        clearInterval(heartbeat);
        heartbeat = undefined;
      }
    }, 15_000);
    heartbeat.unref();
  }

  const websocket: WebSocketHandler<RoomConnection> = {
    maxPayloadLength: ROOM_LIMITS.bytes,
    backpressureLimit: 64 * 1024,
    closeOnBackpressureLimit: true,
    idleTimeout: 45,
    sendPings: true,
    open(ws) {
      sockets.add(ws);
      ensureHeartbeat();
      if (sockets.size > ROOM_LIMITS.connections) ws.close(1013, "Server busy");
    },
    close(ws) {
      sockets.delete(ws);
      detach(ws, false);
    },
    message(ws, raw) {
      const now = Date.now();
      const d = ws.data;
      d.budget = Math.min(24, d.budget + (now - d.last) / 250);
      d.last = now;
      if (d.budget < 1) return void ws.close(1008, "Too many messages");
      d.budget--;
      if (typeof raw !== "string" || Buffer.byteLength(raw) > ROOM_LIMITS.bytes) return void ws.close(1003, "Invalid frame");
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw);
        if (!msg || typeof msg !== "object" || Array.isArray(msg)) throw new Error();
      } catch {
        return error(ws, "Invalid message");
      }
      if (msg.type === "ping" && typeof msg.sent === "number" && Number.isFinite(msg.sent)) {
        return send(ws, { type: "pong", sent: msg.sent, now });
      }
      if (!d.room || !d.member) {
        sweep(now);
        const code = typeof msg.code === "string" ? msg.code : "";
        if (msg.type === "resume") {
          const room = rooms.get(code);
          const member = typeof msg.resume === "string" ? room?.members.get(msg.resume) : undefined;
          if (!room || !member) return send(ws, { type: "ended", message: "This room has ended" });
          return enter(ws, room, member);
        }
        const name = typeof msg.name === "string" ? msg.name.trim() : "";
        if ((msg.type !== "create" && msg.type !== "join") || name.length > 40 || /[\p{Cc}]/u.test(name)) return error(ws, "Invalid room or name");
        let room = rooms.get(code);
        const member: Member = { id: crypto.randomUUID(), name, resume: secret(), expires: 0 };
        if (msg.type === "create") {
          if (rooms.size >= ROOM_LIMITS.rooms) return error(ws, "Too many rooms");
          let newCode: string;
          do newCode = randomBytes(3).toString("hex").toUpperCase(); while (rooms.has(newCode));
          room = { code: newCode, members: new Map(), host: member.id, everyone: true, expires: now + EXPIRY,
            state: { queue: [], index: -1, positionMs: 0, at: now, playing: false, revision: 0 } };
          rooms.set(newCode, room);
        }
        if (!room) return error(ws, "Room not found");
        if (room.members.size >= ROOM_LIMITS.members) return error(ws, "Room is full");
        // Nobody has to give a name; the unnamed are told apart by number.
        if (!name || name === GUEST) member.name = guestName(room);
        room.members.set(member.resume, member);
        return enter(ws, room, member);
      }
      const { room, member } = d;
      if (member.socket !== ws) return;
      const host = member.id === room.host;
      if (msg.type === "leave") return detach(ws, true);
      if (msg.revision !== room.state.revision) {
        error(ws, "Room changed. Try again.");
        return send(ws, snapshot(room));
      }
      if (msg.type === "kick" && host) {
        const target = [...room.members.values()].find((m) => m.id === msg.id && m !== member);
        if (!target) return error(ws, "Member not found");
        room.state.revision++;
        if (target.socket) {
          send(target.socket, { type: "ended", message: "You were removed from the room" });
          const socket = target.socket;
          detach(socket, true);
          socket.close(4002, "Removed");
        } else {
          room.members.delete(target.resume);
          broadcast(room);
        }
        return;
      }
      if (msg.type === "permission" && host && typeof msg.everyone === "boolean") {
        room.everyone = msg.everyone;
        room.state.revision++;
        return broadcast(room);
      }
      if (!host && !room.everyone) return error(ws, "Only the host can control playback");
      if (msg.type === "finish" && !host) return error(ws, "Only the host can advance at the end");
      const old = room.state;
      const next = { ...old, revision: old.revision + 1 };
      if (msg.type === "edit") {
        if (!Array.isArray(msg.queue) || msg.queue.length > ROOM_LIMITS.queue || !Number.isInteger(msg.index)) return error(ws, "Invalid queue");
        const used = new Set<number>();
        const queue: Entry[] = [];
        for (const item of msg.queue) {
          if (typeof item === "number" && Number.isInteger(item) && old.queue[item] && !used.has(item)) {
            used.add(item);
            queue.push(old.queue[item]!);
          } else if (typeof item === "string" && /^[a-f0-9]{16}$/.test(item) && trackDuration(item) !== undefined) {
            queue.push({ id: item, addedBy: member.name });
          } else return error(ws, "Only songs on this server can be shared");
        }
        const index = msg.index as number;
        if (queue.length ? index < 0 || index >= queue.length : index !== -1) return error(ws, "Invalid index");
        next.queue = queue;
        next.index = index;
        if (!queue.length || msg.queue[index] !== old.index) {
          const position = old.index === -1 && typeof msg.positionMs === "number" && Number.isFinite(msg.positionMs)
            ? msg.positionMs : 0;
          next.positionMs = Math.max(0, Math.min(position, trackDuration(queue[index]?.id ?? "") ?? 0));
          next.at = now + START_DELAY;
          next.playing = queue.length > 0 && msg.playing === true;
        }
      } else if (msg.type === "transport" || msg.type === "finish") {
        const index = msg.type === "finish" ? Math.min(old.index + 1, old.queue.length - 1) : msg.index;
        const playing = msg.type === "finish" ? index !== old.index : msg.playing;
        const position = msg.type === "finish" ? (playing ? 0 : trackDuration(old.queue[old.index]?.id ?? "") ?? 0) : msg.positionMs;
        if (typeof index !== "number" || !Number.isInteger(index) || !old.queue[index] ||
            typeof playing !== "boolean" || typeof position !== "number" || !Number.isFinite(position) || position < 0)
          return error(ws, "Invalid playback state");
        next.index = index;
        next.positionMs = Math.min(position, trackDuration(old.queue[index]!.id) ?? position);
        next.playing = playing;
        next.at = now + (playing ? START_DELAY : 0);
      } else return error(ws, "Invalid room command");
      room.state = next;
      scheduleAdvance(room);
      broadcast(room);
    },
  };
  return {
    websocket,
    dispose() {
      if (heartbeat) clearInterval(heartbeat);
      for (const room of rooms.values()) if (room.advance) clearTimeout(room.advance);
    },
    issueTicket() {
      sweep(Date.now());
      if (tickets.size >= 512) return null;
      const ticket = secret();
      tickets.set(ticket, Date.now() + 15_000);
      ensureHeartbeat();
      return ticket;
    },
    consumeTicket(ticket: string) {
      const until = tickets.get(ticket);
      tickets.delete(ticket);
      return until !== undefined && until > Date.now();
    },
  };
}
