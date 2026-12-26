import { expect, test } from "bun:test";
import { NOW_PLAYING_LIMIT, nowPlayingRoutes } from "../src/now-playing";
import { testServer } from "./fixtures";

const key = "k".repeat(43);
const song = { title: "Song", artist: "Artist", album: "Album", durationMs: 200_000, positionMs: 5_000 };
const req = (method: string, headers: Record<string, string> = {}, body?: unknown) =>
  new Request("http://x/api/now-playing", { method, headers: { "X-Status-Key": key, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });

test("writing needs the listen token, reading only the status key", async () => {
  const s = testServer({}, { LISTEN_TOKEN: "listen" });
  const auth = { Authorization: "Bearer listen" };
  try {
    expect((await s.app.request(req("PUT", {}, song))).status).toBe(401);
    expect((await s.app.request(req("DELETE"))).status).toBe(401);
    expect(await (await s.app.request(req("GET"))).json()).toEqual({ playing: null });
    expect((await s.app.request(req("PUT", auth, song))).status).toBe(204);
    const read = await s.app.request(req("GET"));
    expect(read.headers.get("cache-control")).toBe("no-store");
    const { playing } = (await read.json()) as { playing: typeof song };
    expect(playing).toMatchObject({ title: "Song", artist: "Artist", album: "Album", durationMs: 200_000 });
    expect(playing.positionMs).toBeGreaterThanOrEqual(5_000);
    expect(await (await s.app.request(req("GET", { "X-Status-Key": "o".repeat(43) }))).json()).toEqual({ playing: null });
    expect((await s.app.request(req("GET", { "X-Status-Key": "short" }))).status).toBe(400);
    expect((await s.app.request(req("DELETE", auth))).status).toBe(204);
    expect(await (await s.app.request(req("GET"))).json()).toEqual({ playing: null });
  } finally {
    s.close();
  }
});

test("the position runs on, a vanished device is forgotten, and bad songs are refused", async () => {
  let now = 1_000_000;
  const r = nowPlayingRoutes(null, (status, error) => { throw new Error(`${status} ${error}`); }, () => now);
  r.onError((e, c) => c.json({ error: e.message }, 400));
  const call = (method: string, body?: unknown, k = key) =>
    r.request("/", { method, headers: { "X-Status-Key": k }, body: body === undefined ? undefined : JSON.stringify(body) });
  const read = async (k = key) => ((await (await call("GET", undefined, k)).json()) as { playing: { positionMs: number } | null }).playing;

  await call("PUT", song);
  now += 10_000;
  expect((await read())!.positionMs).toBe(15_000);
  now += 190_000; // 5 s past the end: the next song is on its way
  expect((await read())!.positionMs).toBe(200_000);
  now += 20_000;
  expect(await read()).toBeNull();

  for (const bad of [{ ...song, title: " " }, { ...song, durationMs: 0 }, { ...song, positionMs: -1 }, "x", null]) {
    expect((await call("PUT", bad)).status).toBe(400);
  }
  for (let i = 0; i <= NOW_PLAYING_LIMIT; i++) await call("PUT", song, `${String(i).padStart(3, "0")}${"z".repeat(40)}`);
  expect(await read(`000${"z".repeat(40)}`)).toBeNull();
  expect(await read(`001${"z".repeat(40)}`)).not.toBeNull();
});
