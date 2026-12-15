import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { AUTH_MAX_DISTINCT } from "../src/auth-limit";
import { loadConfig, parseListenTokens } from "../src/config";
import { testServer, wav, type TestServer } from "./fixtures";

const ALICE = "alice-secret-token-111";
const BOB = "bob-secret-token-222";
const SOLO = "single-listen-token-333";
const ADMIN = "admin-secret-token-444";
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

describe("LISTEN_TOKENS parsing", () => {
  test("names and tokens, whitespace and a trailing comma tolerated; the name ends at the first colon", () => {
    expect(parseListenTokens(" alice : tok1 ,bob:to:k2, ")).toEqual([
      { name: "alice", token: "tok1" },
      { name: "bob", token: "to:k2" },
    ]);
    expect(parseListenTokens(undefined)).toEqual([]);
    expect(parseListenTokens("")).toEqual([]);
  });

  test("refuses empty names and tokens, and entries without a colon", () => {
    for (const bad of [":tok", "alice:", "alice", "alice: ", ", :x"]) expect(() => parseListenTokens(bad)).toThrow(/LISTEN_TOKENS/);
  });

  test("refuses duplicate names (any case) and duplicate tokens", () => {
    expect(() => parseListenTokens("alice:a,Alice:b")).toThrow(/twice/);
    expect(() => parseListenTokens("alice:a,bob:a")).toThrow(/same token/);
  });

  test("refuses a token equal to ADMIN_TOKEN or LISTEN_TOKEN", () => {
    expect(() => parseListenTokens("alice:adm", { adminToken: "adm" })).toThrow(/ADMIN_TOKEN/);
    expect(() => parseListenTokens("alice:one", { listenToken: "one" })).toThrow(/LISTEN_TOKEN/);
  });

  test("loadConfig applies it with the other tokens from the environment", () => {
    const cfg = loadConfig({ LISTEN_TOKEN: "x", ADMIN_TOKEN: "y", LISTEN_TOKENS: "alice:a,bob:b" });
    expect(cfg.listenTokens.map((l) => l.name)).toEqual(["alice", "bob"]);
    expect(() => loadConfig({ ADMIN_TOKEN: "y", LISTEN_TOKENS: "alice:y" })).toThrow(/ADMIN_TOKEN/);
  });
});

describe("several listeners", () => {
  let srv: TestServer;
  let id: string;
  const get = (path: string, token?: string, extra: Record<string, string> = {}) =>
    srv.app.request(path, { headers: { ...(token ? bearer(token) : {}), ...extra } });

  beforeAll(async () => {
    srv = testServer({ "A/B/01 - Song.wav": wav({ title: "Song", artist: "A", album: "B" }, 1500) }, {
      LISTEN_TOKEN: SOLO,
      LISTEN_TOKENS: `alice:${ALICE},bob:${BOB}`,
      ADMIN_TOKEN: ADMIN,
    });
    await srv.ctx.scanner.scan();
    id = srv.ctx.lib.listTracks({ limit: 1, offset: 0 }).items[0]!.id;
  });
  afterAll(() => srv.close());

  test("every listed token reads, and so does LISTEN_TOKEN next to them", async () => {
    for (const t of [ALICE, BOB, SOLO]) {
      expect({ t, status: (await get("/api/tracks", t)).status }).toEqual({ t, status: 200 });
      expect((await get(`/api/tracks/${id}/stream`, t, { Range: "bytes=0-9" })).status).toBe(206);
    }
  });

  test("no token, a wrong token, a label or a prefix of a token do not", async () => {
    for (const t of [undefined, "nope", "alice", ALICE.slice(0, -1), `${ALICE}x`, ""]) {
      expect({ t, status: (await get("/api/tracks", t)).status }).toEqual({ t, status: 401 });
    }
  });

  test("the admin token reads nothing and a listen token writes nothing", async () => {
    expect((await get("/api/tracks", ADMIN)).status).toBe(401);
    const withListen = await srv.app.request("/api/rescan", { method: "POST", headers: bearer(BOB) });
    expect(withListen.status).toBe(401);
    expect((await srv.app.request("/api/rescan", { method: "POST", headers: bearer(ADMIN) })).status).toBe(200);
  });

  test("health tells each listener the same, and refuses a wrong token", async () => {
    for (const t of [ALICE, BOB, SOLO]) {
      const body = (await (await get("/api/health", t)).json()) as { authRequired: boolean; trackCount?: number };
      expect(body).toMatchObject({ authRequired: true, trackCount: 1 });
    }
    expect(((await (await get("/api/health")).json()) as { trackCount?: number }).trackCount).toBeUndefined();
    expect((await get("/api/health", "wrong")).status).toBe(401);
  });

  test("the web session: any listed token trades for a cookie that reads", async () => {
    for (const t of [ALICE, BOB]) {
      const res = await srv.app.request("/api/session", { method: "POST", headers: bearer(t) });
      expect(res.status).toBe(204);
      const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0]!;
      expect(cookie).toBe(`blednify_listen=${t}`);
      expect((await get("/api/tracks", undefined, { Cookie: cookie })).status).toBe(200);
      expect((await get(`/api/tracks/${id}/stream`, undefined, { Cookie: cookie })).status).toBe(200);
    }
    expect((await srv.app.request("/api/session", { method: "POST", headers: bearer("nope") })).status).toBe(401);
    expect((await get("/api/tracks", undefined, { Cookie: "blednify_listen=alice" })).status).toBe(401);
  });

  test("replies are private to shared caches with several listeners too", async () => {
    expect((await get(`/api/tracks/${id}/stream`, ALICE)).headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
  });

  describe("library backups", () => {
    const KEY_A = "a".repeat(20) + "Alice_Key-123";
    const KEY_B = "b".repeat(20) + "Bob_Key-123456";
    const lib = (method: string, token: string | undefined, key: string, body?: unknown) =>
      srv.app.request("/api/library", {
        method,
        headers: { ...(token ? bearer(token) : {}), "X-Library-Key": key, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });

    test("every listener has a backup of their own; a wrong token or none is refused on every method", async () => {
      expect((await lib("PUT", ALICE, KEY_A, { baseVersion: 0, data: { likes: ["a"] } })).status).toBe(200);
      expect((await lib("PUT", BOB, KEY_B, { baseVersion: 0, data: { likes: ["b"] } })).status).toBe(200);
      expect(((await (await lib("GET", ALICE, KEY_A)).json()) as { data: unknown }).data).toEqual({ likes: ["a"] });
      expect(((await (await lib("GET", BOB, KEY_B)).json()) as { data: unknown }).data).toEqual({ likes: ["b"] });
      for (const method of ["GET", "PUT", "DELETE"])
        for (const t of [undefined, "nope"]) expect((await lib(method, t, KEY_A, { baseVersion: 0, data: {} })).status).toBe(401);
    });

    test("one listener cannot read, overwrite or delete another's backup without their key", async () => {
      // Bob's token with Bob's own (different) key sees only Bob's document...
      expect(((await (await lib("GET", BOB, KEY_B)).json()) as { data: unknown }).data).toEqual({ likes: ["b"] });
      // ...a key nobody stored is 404, whoever asks
      expect((await lib("GET", BOB, "c".repeat(30))).status).toBe(404);
      // ...and writing under his own key leaves Alice's document as it was
      expect((await lib("PUT", BOB, KEY_B, { baseVersion: 1, data: { likes: ["b", "b2"] } })).status).toBe(200);
      expect(((await (await lib("GET", ALICE, KEY_A)).json()) as { data: unknown; version: number })).toMatchObject({ version: 1, data: { likes: ["a"] } });
      // Alice's document is under her key's hash: a PUT with another key never lands on it
      const conflict = await lib("PUT", BOB, KEY_A.replace("Alice", "Mallory"), { baseVersion: 1, data: { evil: true } });
      expect(conflict.status).toBe(409);
      expect(((await (await lib("GET", ALICE, KEY_A)).json()) as { data: unknown }).data).toEqual({ likes: ["a"] });
      // deleting under another key forgets that key's (non-existent) document only
      expect((await lib("DELETE", BOB, "d".repeat(30))).status).toBe(204);
      expect((await lib("GET", ALICE, KEY_A)).status).toBe(200);
    });
  });
});

describe("token guessing with several listeners", () => {
  let srv: TestServer;
  beforeAll(() => {
    srv = testServer({}, { LISTEN_TOKENS: `alice:${ALICE},bob:${BOB}`, ADMIN_TOKEN: ADMIN });
  });
  afterAll(() => srv.close());
  const from = (address: string) => ({ requestIP: () => ({ address }) });
  const get = (token: string, ip: string) =>
    srv.app.request("/api/tracks", { headers: { Authorization: `Bearer ${token}`, "CF-Connecting-IP": ip } }, from("172.18.0.3"));

  test("the limit is per client: one guesser is locked, both listeners still get in from elsewhere", async () => {
    for (let i = 0; i < AUTH_MAX_DISTINCT; i++) expect((await get(`guess-${i}`, "6.6.6.6")).status).toBe(401);
    expect((await get(ALICE, "6.6.6.6")).status).toBe(429); // the right token of any listener, from the locked client
    expect((await get(BOB, "6.6.6.6")).status).toBe(429);
    expect((await get(ALICE, "7.7.7.7")).status).toBe(200);
    expect((await get(BOB, "8.8.8.8")).status).toBe(200);
  });

  test("a stale token repeated by a listener's phone never locks it", async () => {
    for (let i = 0; i < AUTH_MAX_DISTINCT * 2; i++) expect((await get("old-token", "9.9.9.9")).status).toBe(401);
    expect((await get(BOB, "9.9.9.9")).status).toBe(200);
  });
});

describe("only LISTEN_TOKENS (no LISTEN_TOKEN)", () => {
  test("works on its own", async () => {
    const s = testServer({}, { LISTEN_TOKENS: `alice:${ALICE}` });
    try {
      expect((await s.app.request("/api/tracks")).status).toBe(401);
      expect((await s.app.request("/api/tracks", { headers: bearer(ALICE) })).status).toBe(200);
    } finally {
      s.close();
    }
  });
});
