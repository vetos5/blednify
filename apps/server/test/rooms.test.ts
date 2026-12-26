import { expect, test } from "bun:test";

import { createApp, roomsFor } from "../src/app";
import { ROOM_LIMITS } from "../src/rooms";
import { testServer, wav } from "./fixtures";

const PROTOCOL = "blednify-rooms-v1";

async function fixture() {
  const f = testServer({ "track.wav": wav({ title: "Test" }, 5000) }, { LISTEN_TOKEN: "listener", ADMIN_TOKEN: "admin" });
  await f.ctx.scanner.scan();
  const rooms = roomsFor(f.ctx);
  const app = createApp(f.ctx, rooms);
  const server = Bun.serve({
    hostname: "127.0.0.1", port: 0, websocket: rooms.websocket,
    async fetch(req, environment) {
      const res = await app.fetch(req, environment);
      if (res.status !== 204 || new URL(req.url).pathname !== "/api/rooms/socket") return res;
    },
  });
  const url = `ws://127.0.0.1:${server.port}/api/rooms/socket`;
  return {
    f, url,
    ticket: (token: string) => fetch(new URL("/api/rooms/ticket", server.url), { method: "POST", headers: { Authorization: `Bearer ${token}` } }),
    async close() { await server.stop(true); rooms.dispose(); f.close(); },
  };
}

async function client(url: string, auth: { cookie?: string; ticket?: string; origin?: string; bearer?: string } = { bearer: "listener" }) {
  const headers: Record<string, string> = {};
  if (auth.cookie) headers.Cookie = `blednify_listen=${auth.cookie}`;
  if (auth.origin) headers.Origin = auth.origin;
  if (auth.bearer) headers.Authorization = `Bearer ${auth.bearer}`;
  const ws = new WebSocket(url, { protocols: auth.ticket ? [PROTOCOL, `ticket.${auth.ticket}`] : [PROTOCOL], headers });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- frames are read field by field in the assertions
  const frames: { type: string; [key: string]: any }[] = [];
  ws.addEventListener("message", (e) => frames.push(JSON.parse(String(e.data))));
  const opened = await new Promise<boolean>((resolve) => {
    ws.addEventListener("open", () => resolve(true), { once: true });
    ws.addEventListener("error", () => resolve(false), { once: true });
  });
  return {
    ws, opened,
    send: (value: object) => ws.send(JSON.stringify(value)),
    async take(type: string) {
      for (let i = 0; i < 200; i++) {
        const at = frames.findIndex((frame) => frame.type === type);
        if (at >= 0) return frames.splice(at, 1)[0]!;
        await Bun.sleep(5);
      }
      throw new Error(`Missing ${type} frame`);
    },
  };
}

test("authenticates upgrades by bearer, same-origin cookie or a single-use ticket", async () => {
  const s = await fixture();
  try {
    expect((await client(s.url, { bearer: "wrong" })).opened).toBe(false);
    expect((await client(s.url, { bearer: "admin" })).opened).toBe(false);
    expect((await s.ticket("wrong")).status).toBe(401);
    expect((await client(s.url, { cookie: "listener", origin: "https://foreign.invalid" })).opened).toBe(false);
    expect((await client(s.url, { cookie: "listener", origin: s.url.replace("ws:", "http:").split("/api")[0] })).opened).toBe(true);
    const { ticket } = await (await s.ticket("listener")).json() as { ticket: string };
    expect((await client(s.url, { ticket, origin: "https://foreign.invalid" })).opened).toBe(true);
    expect((await client(s.url, { ticket })).opened).toBe(false);
  } finally { await s.close(); }
});

test("real peers exchange state, reject stale updates, hand over and resume", async () => {
  const s = await fixture();
  try {
    const a = await client(s.url);
    const b = await client(s.url);
    const c = await client(s.url);
    a.send({ type: "create", name: "Ada" });
    const host = await a.take("joined");
    const { code } = await a.take("state");
    b.send({ type: "join", name: "Bea", code });
    const guest = await b.take("joined");
    await b.take("state");
    await a.take("state");
    c.send({ type: "join", name: "Chen", code });
    const third = await c.take("joined");
    await Promise.all([a.take("state"), b.take("state"), c.take("state")]);
    const id = s.f.ctx.db.sql.query<{ id: string }, []>("SELECT id FROM tracks").get()!.id;
    b.send({ type: "edit", revision: 0, queue: [id], index: 0, playing: true });
    const added = await a.take("state");
    expect(added.state.queue).toEqual([{ id, addedBy: "Bea" }]);
    expect(added.state.at).toBeGreaterThan(Date.now());
    await Promise.all([b.take("state"), c.take("state")]);
    c.send({ type: "transport", revision: 0, index: 0, playing: false, positionMs: 12 });
    expect((await c.take("error")).message).toContain("changed");
    expect((await c.take("state")).state.playing).toBe(true);
    a.send({ type: "permission", revision: 1, everyone: false });
    await Promise.all([a.take("state"), b.take("state"), c.take("state")]);
    b.send({ type: "transport", revision: 2, index: 0, playing: false, positionMs: 12 });
    expect((await b.take("error")).message).toContain("Only the host");
    a.ws.close();
    expect((await b.take("state")).host).toBe(guest.id);
    await c.take("state");
    const restored = await client(s.url);
    restored.send({ type: "resume", code, resume: host.resume });
    expect((await restored.take("joined")).id).toBe(host.id);
    expect((await restored.take("state")).host).toBe(guest.id);
    await Promise.all([b.take("state"), c.take("state")]);
    b.send({ type: "kick", revision: 2, id: third.id });
    expect((await c.take("ended")).message).toContain("removed");
    b.send({ type: "ping", sent: 123 });
    expect((await b.take("pong")).sent).toBe(123);
  } finally { await s.close(); }
});

test("enforces member, queue, frame and message rate limits", async () => {
  const s = await fixture();
  try {
    const host = await client(s.url);
    host.send({ type: "create", name: "Host" });
    const { code } = await host.take("state");
    host.send({ type: "edit", revision: 0, queue: Array(ROOM_LIMITS.queue + 1).fill(0), index: 0 });
    expect((await host.take("error")).message).toContain("Invalid queue");
    host.ws.send("{");
    expect((await host.take("error")).message).toBe("Invalid message");
    for (let i = 1; i <= ROOM_LIMITS.members; i++) {
      const guest = await client(s.url);
      guest.send({ type: "join", code, name: `Guest ${i}` });
      if (i < ROOM_LIMITS.members) await guest.take("joined");
      else expect((await guest.take("error")).message).toBe("Room is full");
    }
    for (const [frame, count] of [["x".repeat(ROOM_LIMITS.bytes + 1), 1], ['{"type":"ping","sent":1}', 30]] as const) {
      const peer = await client(s.url);
      const closed = new Promise<number>((resolve) => peer.ws.addEventListener("close", (e) => resolve(e.code)));
      for (let i = 0; i < count; i++) peer.ws.send(frame);
      expect(await closed).not.toBe(1000);
    }
  } finally { await s.close(); }
});

test("a playing room advances when the host cannot report the end", async () => {
  const s = await fixture();
  try {
    const host = await client(s.url);
    host.send({ type: "create", name: "Host" });
    await host.take("state");
    const id = s.f.ctx.db.sql.query<{ id: string }, []>("SELECT id FROM tracks").get()!.id;
    host.send({ type: "edit", revision: 0, queue: [id, id], index: 0, playing: true, positionMs: 4990 });
    await host.take("state");
    await Bun.sleep(2450);
    expect((await host.take("state")).state.index).toBe(1);
  } finally { await s.close(); }
});

test("nobody has to give a name: the unnamed are numbered guests", async () => {
  const s = await fixture();
  try {
    const a = await client(s.url);
    a.send({ type: "create", name: "" });
    const { code } = await a.take("state");
    const b = await client(s.url);
    b.send({ type: "join", code });
    await b.take("state");
    const c = await client(s.url);
    c.send({ type: "join", code, name: "Guest" });
    const names = async () => (await c.take("state")).members.map((m: { name: string }) => m.name);
    expect(await names()).toEqual(["Guest", "Guest 2", "Guest 3"]);
    // A number given up by leaving is the next one handed out.
    b.send({ type: "leave" });
    expect(await names()).toEqual(["Guest", "Guest 3"]);
    const d = await client(s.url);
    d.send({ type: "join", code, name: "  " });
    expect(await names()).toEqual(["Guest", "Guest 3", "Guest 2"]);
  } finally { await s.close(); }
});
