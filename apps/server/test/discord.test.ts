import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testServer } from "./fixtures";

// The companion is plain JavaScript for Node with no types of its own.
const companion = (await import(join(import.meta.dir, "../../../tools/discord/blednify-discord.mjs"))) as Record<string, (...args: unknown[]) => unknown>;
type Activity = { type: number; details: string; state: string; timestamps: { start: number; end: number } } | null;
type Frame = { op: number; data: { client_id?: string; cmd?: string; args?: { pid: number; activity: Activity } } };

const key = "k".repeat(43);

test("the code from the app is read, anything else is not", () => {
  expect(companion.parseCode!(` https://music.example.com/#${key}\n`)).toEqual({ server: "https://music.example.com", key });
  expect(companion.parseCode!(`http://10.0.0.2:8787/sub#${key}`)).toEqual({ server: "http://10.0.0.2:8787/sub", key });
  for (const bad of [undefined, "", "https://music.example.com", `ftp://x#${key}`, "https://x#short"]) expect(companion.parseCode!(bad)).toBeNull();
});

test("fields fit Discord's limits and only real changes are sent", () => {
  const song = { title: "A", artist: "é".repeat(200), durationMs: 100_000, positionMs: 10_000 };
  const a = companion.activityOf!(song, 1_000_000) as NonNullable<Activity>;
  expect(a.details.length).toBe(2);
  expect([...a.state].length).toBe(128);
  expect(a.timestamps).toEqual({ start: 990_000, end: 1_090_000 });
  expect(companion.changed!(a, companion.activityOf!({ ...song, positionMs: 15_100 }, 1_005_000))).toBe(false);
  expect(companion.changed!(a, companion.activityOf!({ ...song, positionMs: 60_000 }, 1_005_000))).toBe(true);
  expect(companion.changed!(a, null)).toBe(true);
  expect(companion.changed!(null, null)).toBe(false);
});

test.skipIf(process.platform === "win32")("a song goes from the server to Discord's socket, and a pause clears it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "blednify-discord-"));
  const s = testServer({}, { LISTEN_TOKEN: "listen" });
  const http = Bun.serve({ port: 0, fetch: (req) => s.app.fetch(req) });
  const frames: Frame[] = [];
  const sockets: Socket[] = [];
  const discord = createServer((socket) => {
    sockets.push(socket);
    let rest: Buffer = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      const got = companion.decode!(Buffer.concat([rest, chunk as Buffer])) as { frames: Frame[]; rest: Buffer };
      rest = got.rest;
      for (const f of got.frames) {
        frames.push(f);
        if (f.op !== 0) continue;
        // In two pieces: a socket is free to split a frame anywhere.
        const ready = companion.encode!(1, { cmd: "DISPATCH", evt: "READY" }) as Buffer;
        socket.write(ready.subarray(0, 5));
        setTimeout(() => socket.write(ready.subarray(5)), 10);
      }
    });
  });
  const path = join(dir, "discord-ipc-3");
  await new Promise<void>((resolve) => discord.listen(path, resolve));
  const send = (method: string, body?: object) =>
    fetch(`http://localhost:${http.port}/api/now-playing`, {
      method, headers: { Authorization: "Bearer listen", "X-Status-Key": key }, body: body && JSON.stringify(body),
    });
  const activities = () => frames.filter((f) => f.data.cmd === "SET_ACTIVITY").map((f) => f.data.args!.activity);
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 200 && !ok(); i++) await Bun.sleep(10);
    expect(ok()).toBe(true);
  };
  const stop = new AbortController();
  const running = companion.run!([{ server: `http://localhost:${http.port}`, key: "o".repeat(43) }, { server: `http://localhost:${http.port}`, key }], "123456789012345678", {
    signal: stop.signal, paths: [join(dir, "discord-ipc-0"), path], pollMs: 20, log: () => {},
  }) as Promise<void>;
  try {
    await Bun.sleep(60);
    expect(frames).toEqual([]); // nothing playing: Discord is left alone
    await send("PUT", { title: "One", artist: "Band", durationMs: 200_000, positionMs: 0 });
    await until(() => activities().length === 1);
    expect(frames[0]).toMatchObject({ op: 0, data: { client_id: "123456789012345678" } });
    expect(activities()[0]).toMatchObject({ type: 2, details: "One", state: "Band" });
    await Bun.sleep(100);
    expect(activities().length).toBe(1);
    await send("DELETE");
    await until(() => activities().length === 2);
    expect(activities()[1]).toBeNull();
    // Discord restarts: the next song finds it again.
    sockets[0]!.destroy();
    await send("PUT", { title: "Two", artist: "Band", durationMs: 200_000, positionMs: 0 });
    await until(() => activities().length === 3);
    expect(sockets.length).toBe(2);
  } finally {
    stop.abort();
    await running;
    discord.close();
    void http.stop(true);
    s.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
