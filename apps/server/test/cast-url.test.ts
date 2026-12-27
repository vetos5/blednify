import { afterAll, beforeAll, expect, test } from "bun:test";
import { castContentType, castSigner, CAST_TTL_SECONDS } from "../src/cast-url";
import { testServer, wav, type TestServer } from "./fixtures";

const auth = { Authorization: "Bearer cast-listener", "Content-Type": "application/json" };
let fixture: TestServer;
let ids: string[];

beforeAll(async () => {
  fixture = testServer({
    "One.wav": wav({ title: "One" }, 100),
    "Two.wav": wav({ title: "Two" }, 100),
  }, { LISTEN_TOKEN: "cast-listener", ADMIN_TOKEN: "cast-admin" });
  await fixture.ctx.scanner.scan();
  const response = await fixture.app.request("/api/tracks", { headers: auth });
  ids = (await response.json() as { items: { id: string }[] }).items.map((item) => item.id);
});
afterAll(() => fixture.close());

test("Cast grant expires at the expiry second and binds the expiry and track", () => {
  let now = 1_000;
  const signer = castSigner(() => now);
  const { expires, sig } = signer.issue("one");
  expect(expires).toBe(1 + CAST_TTL_SECONDS);
  expect(signer.accepts("one", String(expires), sig)).toBe(true);
  expect(signer.accepts("two", String(expires), sig)).toBe(false);
  expect(signer.accepts("one", String(expires + 1), sig)).toBe(false);
  now = expires * 1_000;
  expect(signer.accepts("one", String(expires), sig)).toBe(false);
});

test("Cast URL requires the listen token and authorizes only the signed media", async () => {
  const issue = (headers?: Record<string, string>) => fixture.app.request("/api/cast-url", {
    method: "POST", body: JSON.stringify({ id: ids[0] }), headers,
  });
  expect((await issue()).status).toBe(401);
  expect((await issue({ Authorization: "Bearer cast-admin" })).status).toBe(401);
  const response = await issue(auth);
  expect(response.status).toBe(200);
  const { stream, contentType } = await response.json() as { stream: string; contentType: string };
  expect(stream).not.toContain("cast-listener");
  const part = await fixture.app.request(stream, { headers: { Range: "bytes=0-31", Origin: "https://receiver.invalid" } });
  expect(part.status).toBe(206);
  expect(part.headers.get("content-type")).toBe(contentType);
  expect(part.headers.get("content-range")).toMatch(/^bytes 0-31\//);
  expect(part.headers.get("access-control-allow-origin")).toBe("*");
  expect(part.headers.get("cache-control")).toBe("private, no-store");
  const preflight = await fixture.app.request(stream, { method: "OPTIONS", headers: {
    Origin: "https://receiver.invalid", "Access-Control-Request-Method": "GET",
    "Access-Control-Request-Headers": "Range", "Access-Control-Request-Private-Network": "true",
  } });
  expect(preflight.status).toBe(204);
  expect(preflight.headers.get("access-control-allow-private-network")).toBe("true");
  expect((await part.arrayBuffer()).byteLength).toBe(32);
  const head = await fixture.app.request(stream, { method: "HEAD" });
  expect(head.status).toBe(200);
  expect((await head.arrayBuffer()).byteLength).toBe(0);
  expect((await fixture.app.request(stream.replace(ids[0]!, ids[1]!))).status).toBe(401);
  expect((await fixture.app.request(stream + "00")).status).toBe(401);
  const query = stream.slice(stream.indexOf("?"));
  const token = new URLSearchParams(query).get("sig");
  expect((await fixture.app.request(`/api/rescan${query}`, {
    method: "POST", headers: { Authorization: `Bearer ${token}` },
  })).status).toBe(401);
  expect((await fixture.app.request(`/api/tracks/${ids[0]}/stream${query}`)).status).toBe(401);
});

test("stereo AAC in MP4 goes to the receiver as it is, whatever the tag reader calls it", () => {
  for (const codec of ["AAC", "AAC LC", "MPEG-4/AAC"]) expect(castContentType("audio/mp4", codec, 2, 44_100)).toBe("audio/mp4");
  expect(castContentType("audio/mp4", "MPEG-4/ALAC", 2, 44_100)).toBeNull();
  expect(castContentType("audio/mp4", "MPEG-4/AAC", 6, 48_000)).toBeNull();
});
