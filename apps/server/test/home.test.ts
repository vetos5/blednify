import { afterAll, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { createApp } from "../src/app";
import { CHALLENGES_PER_MINUTE, isLanCaller } from "../src/home";
import { testServer } from "./fixtures";

const open = testServer();
const closed = testServer({}, { LISTEN_TOKEN: "private" });
afterAll(() => {
  open.close();
  closed.close();
});

const nonce = "ab".repeat(32);
const from = (address: string) => ({ requestIP: () => ({ address }) });
const challenge = (app: typeof open.app, query = `nonce=${nonce}`, address = "192.168.1.20", headers: Record<string, string> = {}) =>
  app.request(`/.well-known/blednify-home?${query}`, { headers: { Host: "192.168.1.10:8787", ...headers } }, from(address));
const keyOf = async (app: typeof open.app, token?: string) =>
  ((await (await app.request("/api/home-key", { headers: token ? { Authorization: `Bearer ${token}` } : {} })).json()) as { key: string }).key;

test("the instance ID is public, stable across app starts and distinct for another library", async () => {
  const path = "/.well-known/blednify-instance";
  const res = await closed.app.request(path);
  const body = await res.json();
  expect(res.status).toBe(200);
  expect(res.headers.get("Cache-Control")).toBe("no-store");
  expect(body).toEqual({ instanceId: expect.stringMatching(/^[a-f0-9]{32}$/) });
  expect(await (await createApp(closed.ctx).request(path)).json()).toEqual(body);
  expect(await (await open.app.request(path)).json()).not.toEqual(body);
});

test("the home key needs the listen token and is open on an open server", async () => {
  expect((await closed.app.request("/api/home-key")).status).toBe(401);
  expect((await closed.app.request("/api/home-key", { headers: { Authorization: "Bearer wrong" } })).status).toBe(401);
  const key = await keyOf(closed.app, "private");
  expect(key).toMatch(/^[a-f0-9]{64}$/);
  expect(await keyOf(createApp(closed.ctx), "private")).toBe(key);
  expect(await keyOf(open.app)).not.toBe(key);
});

test("the challenge is answered with an HMAC over the nonce and the Host, never needing a token", async () => {
  const res = await challenge(closed.app);
  expect(res.status).toBe(200);
  expect(res.headers.get("Cache-Control")).toBe("no-store");
  const key = await keyOf(closed.app, "private");
  const proof = createHmac("sha256", Buffer.from(key, "hex")).update(`blednify-home-v1|${nonce}|192.168.1.10:8787`).digest("hex");
  expect(await res.json()).toEqual({ proof });
});

test("a challenge needs a bounded hexadecimal nonce", async () => {
  for (const q of ["", "nonce=abc", `nonce=${"a".repeat(65)}`, `nonce=${"z".repeat(64)}`]) expect((await challenge(open.app, q)).status).toBe(400);
});

test("only callers on a private network are answered", async () => {
  expect((await challenge(open.app, undefined, "8.8.8.8")).status).toBe(403);
  expect((await challenge(open.app, undefined, "172.18.0.3", { "CF-Connecting-IP": "8.8.8.8" })).status).toBe(403);
  expect((await challenge(open.app, undefined, "127.0.0.1", { "X-Forwarded-For": "8.8.8.8, 10.0.0.2" })).status).toBe(403);
  expect((await challenge(open.app, undefined, "127.0.0.1", { "X-Forwarded-For": "192.168.1.20" })).status).toBe(200);
  for (const a of ["10.1.2.3", "100.101.1.1", "::1", "::ffff:192.168.0.4", "fd00::5", "fe80::1"]) expect(isLanCaller(new Headers(), a)).toBe(true);
  expect(isLanCaller(new Headers(), undefined)).toBe(false);
});

test("challenges are rate limited per client", async () => {
  const srv = testServer();
  try {
    for (let i = 0; i < CHALLENGES_PER_MINUTE; i++) await challenge(srv.app, `nonce=${i.toString(16).padStart(32, "0")}`);
    const limited = await challenge(srv.app);
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBeTruthy();
    expect((await challenge(srv.app, undefined, "192.168.1.21")).status).toBe(200);
  } finally {
    srv.close();
  }
});
