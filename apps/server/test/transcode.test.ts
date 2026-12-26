import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decide, snapKbps, sourceKbps, Transcoder } from "../src/transcode";
import { testServer, wav, type TestServer } from "./fixtures";

const lossy = (bitrate: number | null, extra: Partial<Parameters<typeof decide>[0]> = {}) => ({
  bitrate,
  lossless: false,
  size: 4_000_000,
  durationMs: 240_000,
  ...extra,
});

describe("quality rule", () => {
  test("snaps to the offered tiers", () => {
    expect([50, 96, 100, 160, 200, 256, 320, 999].map(snapKbps)).toEqual([96, 96, 96, 160, 160, 256, 256, 256]);
  });

  test("lossless is always converted", () => {
    expect(decide({ bitrate: 900, lossless: true, size: 1, durationMs: 1 }, 256)).toEqual({ transcode: true, kbps: 256 });
  });

  test("lossy is converted only when more than 15% above the target", () => {
    expect(decide(lossy(320), 256).transcode).toBe(true); // 320 > 294.4
    expect(decide(lossy(256), 256).transcode).toBe(false);
    expect(decide(lossy(294), 256).transcode).toBe(false);
    expect(decide(lossy(295), 256).transcode).toBe(true);
    expect(decide(lossy(128), 160).transcode).toBe(false);
    expect(decide({ ...lossy(128), channels: 6 }, 256).transcode).toBe(true);
    expect(decide(lossy(192), 160).transcode).toBe(true); // 192 > 184
    expect(decide(lossy(128), 96).transcode).toBe(true);
  });

  test("an unknown bitrate falls back to size over duration, then to the original", () => {
    expect(sourceKbps(lossy(null))).toBe(133); // 4 MB over 4 min
    expect(decide(lossy(null, { size: 9_000_000 }), 96).transcode).toBe(true);
    expect(decide(lossy(null, { size: 0, durationMs: 0 }), 96).transcode).toBe(false);
  });
});

/** A stand-in for ffmpeg: logs its arguments, takes a moment, writes its last argument. */
function fakeFfmpeg(dir: string, opts: { fail?: boolean; sleep?: string } = {}): string {
  const path = join(dir, "fake-ffmpeg");
  writeFileSync(
    path,
    `#!/bin/sh
echo "$@" >> "${dir}/calls.log"
sleep ${opts.sleep ?? "0.15"}
${opts.fail ? "echo boom >&2; exit 1" : 'for a; do last=$a; done; printf "FAKE-M4A-%s" "$last" > "$last"'}
`,
  );
  chmodSync(path, 0o755);
  return path;
}
const calls = (dir: string) => (existsSync(join(dir, "calls.log")) ? readFileSync(join(dir, "calls.log"), "utf8").trim().split("\n") : []);

describe("GET /api/tracks/:id/stream?kbps", () => {
  let tools: string;
  let srv: TestServer;
  let id: string;
  const stream = (q: string, headers: Record<string, string> = {}) => srv.app.request(`/api/tracks/${id}/stream${q}`, { headers });

  beforeAll(async () => {
    tools = mkdtempSync(join(tmpdir(), "blednify-fakeffmpeg-"));
    srv = testServer({ "A/B/01 - Song.wav": wav({ title: "Song", artist: "A", album: "B" }, 2000) }, { FFMPEG_PATH: fakeFfmpeg(tools) });
    await srv.ctx.scanner.scan();
    id = srv.ctx.lib.listTracks({ limit: 1, offset: 0 }).items[0]!.id;
  });
  afterAll(() => {
    srv.close();
    rmSync(tools, { recursive: true, force: true });
  });

  test("without kbps the original is served, labelled as such", async () => {
    const res = await stream("");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("audio/wav");
    expect(res.headers.get("x-stream-quality")).toMatch(/^original; kbps=\d+$/);
    expect(calls(tools)).toHaveLength(0);
  });

  test("a lossless source is converted, cached, and a repeat is a cache hit", async () => {
    const first = await stream("?kbps=160");
    expect(first.status).toBe(200);
    expect(first.headers.get("content-type")).toBe("audio/mp4");
    expect(first.headers.get("x-stream-quality")).toBe("aac-lc; kbps=160");
    expect(first.headers.get("accept-ranges")).toBe("bytes");
    expect((await first.text()).startsWith("FAKE-M4A-")).toBe(true);
    const args = calls(tools).at(-1)!;
    expect(args).toContain("-b:a 160k");
    expect(args).toContain("-movflags +faststart");
    expect(args).toContain("-profile:a aac_low");
    const before = calls(tools).length;
    const again = await stream("?kbps=160");
    expect(again.status).toBe(200);
    await again.arrayBuffer();
    expect(calls(tools)).toHaveLength(before);
    expect(readdirSync(join(srv.dataDir, "transcode")).filter((n) => n.endsWith(".m4a"))).toHaveLength(1);
    expect(readdirSync(join(srv.dataDir, "transcode")).filter((n) => n.endsWith(".tmp"))).toHaveLength(0);
  });

  test("the converted file supports ranges and conditional requests", async () => {
    const full = await stream("?kbps=160");
    const etag = full.headers.get("etag")!;
    const part = await stream("?kbps=160", { Range: "bytes=2-5" });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toMatch(/^bytes 2-5\/\d+$/);
    expect(part.headers.get("x-stream-quality")).toBe("aac-lc; kbps=160");
    expect((await part.arrayBuffer()).byteLength).toBe(4);
    expect((await stream("?kbps=160", { "If-None-Match": etag })).status).toBe(304);
  });

  test("odd kbps values snap to a tier; non-numbers are refused", async () => {
    const res = await stream("?kbps=200");
    expect(res.headers.get("x-stream-quality")).toBe("aac-lc; kbps=160");
    await res.arrayBuffer();
    expect((await stream("?kbps=abc")).status).toBe(400);
  });

  test("a source already at or under the target is served as is", async () => {
    srv.ctx.db.sql.query("UPDATE tracks SET lossless = 0, bitrate = 128 WHERE id = ?").run(id);
    const before = calls(tools).length;
    const res = await stream("?kbps=160");
    expect(res.headers.get("x-stream-quality")).toBe("original; kbps=128");
    expect(res.headers.get("content-type")).toBe("audio/wav");
    await res.arrayBuffer();
    expect(calls(tools)).toHaveLength(before);
    const high = await stream("?kbps=96");
    expect(high.headers.get("x-stream-quality")).toBe("aac-lc; kbps=96");
    await high.arrayBuffer();
    srv.ctx.db.sql.query("UPDATE tracks SET lossless = 1 WHERE id = ?").run(id);
  });

  test("changing the source file invalidates its copies", async () => {
    const src = join(srv.musicDir, "A/B/01 - Song.wav");
    const before = readdirSync(join(srv.dataDir, "transcode")).filter((n) => n.endsWith(".m4a") && n.includes("-256-"));
    await (await stream("?kbps=256")).arrayBuffer();
    const made = readdirSync(join(srv.dataDir, "transcode")).filter((n) => n.includes("-256-"));
    expect(made.length).toBe(before.length + 1);
    const t = new Date(Date.now() + 5000);
    utimesSync(src, t, t);
    const n = calls(tools).length;
    await (await stream("?kbps=256")).arrayBuffer();
    expect(calls(tools)).toHaveLength(n + 1); // converted again
    expect(readdirSync(join(srv.dataDir, "transcode")).filter((x) => x.includes("-256-"))).toHaveLength(1); // the stale copy is gone
  });

  test("a failing ffmpeg falls back to the original", async () => {
    const bad = mkdtempSync(join(tmpdir(), "blednify-badffmpeg-"));
    const s = testServer({ "A/B/01 - Song.wav": wav({ title: "Song", artist: "A", album: "B" }, 1000) }, { FFMPEG_PATH: fakeFfmpeg(bad, { fail: true, sleep: "0" }) });
    try {
      await s.ctx.scanner.scan();
      const tid = s.ctx.lib.listTracks({ limit: 1, offset: 0 }).items[0]!.id;
      const res = await s.app.request(`/api/tracks/${tid}/stream?kbps=96`);
      expect(res.status).toBe(200);
      expect(res.headers.get("x-stream-quality")).toMatch(/^original/);
      expect(res.headers.get("content-type")).toBe("audio/wav");
      expect(readdirSync(join(s.dataDir, "transcode"))).toEqual([]);
    } finally {
      s.close();
      rmSync(bad, { recursive: true, force: true });
    }
  });

  test("a missing ffmpeg binary also falls back", async () => {
    const s = testServer({ "A/B/01 - Song.wav": wav({ title: "Song", artist: "A", album: "B" }, 1000) }, { FFMPEG_PATH: "/nonexistent/ffmpeg" });
    try {
      await s.ctx.scanner.scan();
      const tid = s.ctx.lib.listTracks({ limit: 1, offset: 0 }).items[0]!.id;
      const res = await s.app.request(`/api/tracks/${tid}/stream?kbps=96`);
      expect(res.status).toBe(200);
      const forced = await s.app.request(`/api/tracks/${tid}/stream?kbps=256&stereo=1`);
      expect(forced.status).toBe(503);
      expect(forced.headers.get("cache-control")).toBe("no-store");
      expect(res.headers.get("x-stream-quality")).toMatch(/^original/);
    } finally {
      s.close();
    }
  });
});

describe("TRANSCODE=0", () => {
  test("serves the original and never starts ffmpeg", async () => {
    const tools = mkdtempSync(join(tmpdir(), "blednify-fakeffmpeg-"));
    const s = testServer({ "A/B/01 - Song.wav": wav({ title: "Song", artist: "A", album: "B" }, 1000) }, { TRANSCODE: "0", FFMPEG_PATH: fakeFfmpeg(tools) });
    try {
      expect(s.ctx.transcoder).toBeNull();
      await s.ctx.scanner.scan();
      const tid = s.ctx.lib.listTracks({ limit: 1, offset: 0 }).items[0]!.id;
      const res = await s.app.request(`/api/tracks/${tid}/stream?kbps=96`);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("audio/wav");
      expect(res.headers.get("x-stream-quality")).toMatch(/^original/);
      await res.arrayBuffer();
      expect(calls(tools)).toHaveLength(0);
      expect(existsSync(join(s.dataDir, "transcode"))).toBe(false);
    } finally {
      s.close();
      rmSync(tools, { recursive: true, force: true });
    }
  });
});

describe("Transcoder", () => {
  let dir: string;
  let src: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "blednify-tc-"));
    src = join(dir, "src.wav");
    writeFileSync(src, "source");
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const make = (cache: string, o: Partial<ConstructorParameters<typeof Transcoder>[0]> = {}) => {
    let running = 0;
    let peak = 0;
    const t = new Transcoder({
      dir: cache,
      ffmpeg: "ffmpeg",
      cacheBytes: 1 << 30,
      concurrency: 2,
      run: async (args) => {
        running++;
        peak = Math.max(peak, running);
        await Bun.sleep(40);
        writeFileSync(args.at(-1)!, "x".repeat(1000));
        running--;
        return { code: 0, stderr: "" };
      },
      ...o,
    });
    return { t, peak: () => peak };
  };

  test("runs at most `concurrency` jobs at once and queues the rest", async () => {
    const { t, peak } = make(join(dir, "c1"));
    const paths = await Promise.all(Array.from({ length: 6 }, (_, i) => t.get(`track${i}`, src, 160)));
    expect(paths.every((p) => p && existsSync(p))).toBe(true);
    expect(t.started).toBe(6);
    expect(peak()).toBe(2);
    expect(t.peakActive).toBe(2);
  });

  test("parallel requests for the same song and quality share one job", async () => {
    const { t } = make(join(dir, "c2"));
    const paths = await Promise.all([t.get("same", src, 96), t.get("same", src, 96), t.get("same", src, 96)]);
    expect(new Set(paths).size).toBe(1);
    expect(t.started).toBe(1);
    await t.get("same", src, 160); // another quality is its own job
    expect(t.started).toBe(2);
  });

  test("a failed conversion is not retried at once", async () => {
    let n = 0;
    const { t } = make(join(dir, "c3"), { run: async () => (n++, { code: 1, stderr: "bad" }) });
    expect(await t.get("x", src, 96)).toBeNull();
    expect(await t.get("x", src, 96)).toBeNull();
    expect(n).toBe(1);
    expect(readdirSync(join(dir, "c3"))).toEqual([]);
  });

  test("evicts least recently used copies above the size limit", async () => {
    const { t } = make(join(dir, "c4"), { cacheBytes: 2500 });
    const a = (await t.get("a", src, 96))!;
    const b = (await t.get("b", src, 96))!;
    // a was used last: touch it, then add a third copy, which pushes the cache over the limit
    // b was last used a minute ago (atime and mtime both: the cache counts the later of the two, and on a fast host
    // b's creation can land in the same millisecond as a's touch)
    const old = new Date(Date.now() - 60_000);
    utimesSync(b, old, old);
    await t.get("a", src, 96);
    const c = (await t.get("c", src, 96))!;
    await t.trim(c);
    expect(existsSync(a)).toBe(true);
    expect(existsSync(b)).toBe(false);
    expect(existsSync(c)).toBe(true);
    expect(t.usedBytes()).toBeLessThanOrEqual(2500);
  });

  test("leftover temp files from a killed run are cleaned at start", () => {
    const cache = join(dir, "c5");
    make(cache);
    writeFileSync(join(cache, ".dead.tmp"), "half");
    make(cache);
    expect(readdirSync(cache)).toEqual([]);
  });
});

// The arguments are only believable against the real thing.
const hasFfmpeg = Bun.which("ffmpeg") !== null && Bun.which("ffprobe") !== null;
describe.skipIf(!hasFfmpeg)("real ffmpeg", () => {
  test("plain 5.1 E-AC-3 scans without ffprobe and converts to stereo", async () => {
    const fullScale = Array.from({ length: 6 }, () => "0.999*sin(2*PI*997*t)").join("|");
    const encoded = Bun.spawnSync(["ffmpeg", "-v", "error", "-f", "lavfi", "-i",
      `aevalsrc=${fullScale}:s=48000:c=5.1`, "-t", "0.3", "-c:a", "eac3", "-f", "eac3", "-"]);
    expect(encoded.exitCode).toBe(0);
    const s = testServer({ "Surround.eac3": encoded.stdout }, { FFPROBE_PATH: "/missing/ffprobe" });
    try {
      await s.ctx.scanner.scan();
      const t = s.ctx.lib.listTracks({ limit: 1, offset: 0 }).items[0]!;
      expect(t).toMatchObject({ mimeType: "audio/eac3", channels: 6, immersive: null });
      const res = await s.app.request(`/api/tracks/${t.id}/stream?kbps=256&stereo=1`);
      expect(res.headers.get("x-stream-quality")).toBe("aac-lc; kbps=256");
      const file = join(s.dataDir, "surround.m4a");
      writeFileSync(file, new Uint8Array(await res.arrayBuffer()));
      const probe = Bun.spawnSync(["ffprobe", "-v", "error", "-show_entries", "stream=channels", "-of", "csv=p=0", file]);
      expect(probe.stdout.toString().trim()).toBe("2");
      const decoded = Bun.spawnSync(["ffmpeg", "-v", "error", "-i", file, "-f", "f32le", "-"]);
      expect(decoded.exitCode).toBe(0);
      let peak = 0;
      for (let i = 0; i < decoded.stdout.length; i += 4) peak = Math.max(peak, Math.abs(decoded.stdout.readFloatLE(i)));
      expect(peak).toBeGreaterThan(0.5);
      expect(peak).toBeLessThan(1);
    } finally {
      s.close();
    }
  });

  test("a lossless file becomes a seekable AAC-LC .m4a at the asked bitrate", async () => {
    const s = testServer({ "A/B/01 - Song.wav": wav({ title: "Song", artist: "A", album: "B" }, 4000) });
    try {
      await s.ctx.scanner.scan();
      const tid = s.ctx.lib.listTracks({ limit: 1, offset: 0 }).items[0]!.id;
      const res = await s.app.request(`/api/tracks/${tid}/stream?kbps=96`);
      expect(res.headers.get("x-stream-quality")).toBe("aac-lc; kbps=96");
      const bytes = new Uint8Array(await res.arrayBuffer());
      const file = join(s.dataDir, "out.m4a");
      writeFileSync(file, bytes);
      const probe = Bun.spawnSync(["ffprobe", "-v", "error", "-show_entries", "stream=codec_name,profile:format=format_name,duration", "-of", "json", file]);
      const info = JSON.parse(probe.stdout.toString()) as { streams: { codec_name: string; profile: string }[]; format: { duration: string } };
      expect(info.streams[0]!.codec_name).toBe("aac");
      expect(info.streams[0]!.profile).toBe("LC");
      expect(Number(info.format.duration)).toBeGreaterThan(3.5);
      // +faststart: the moov box comes before mdat
      const head = Buffer.from(bytes.slice(0, 4096)).toString("latin1");
      expect(head.indexOf("moov")).toBeGreaterThan(-1);
      expect(head.indexOf("moov")).toBeLessThan(head.indexOf("mdat") === -1 ? Infinity : head.indexOf("mdat"));
    } finally {
      s.close();
    }
  });
});

describe("hardening", () => {
  function setup(opts: { concurrency?: number; maxQueue?: number } = {}) {
    const dir = mkdtempSync(join(tmpdir(), "blednify-tq-"));
    const src = join(dir, "src.wav");
    writeFileSync(src, "x");
    const gates: (() => void)[] = [];
    const seen: string[][] = [];
    const run = (args: string[]) =>
      new Promise<{ code: number; stderr: string }>((resolve) => {
        seen.push(args);
        gates.push(() => {
          writeFileSync(args.at(-1)!, "M4A");
          resolve({ code: 0, stderr: "" });
        });
      });
    const tc = new Transcoder({ dir: join(dir, "cache"), ffmpeg: "unused", cacheBytes: 1 << 30, concurrency: opts.concurrency ?? 1, maxQueue: opts.maxQueue, run });
    const tick = () => new Promise((r) => setTimeout(r, 5));
    return { dir, src, tc, gates, seen, tick, done: () => rmSync(dir, { recursive: true, force: true }) };
  }

  test("ffmpeg may only open a plain file, runs on a couple of threads, and the source follows the flag", async () => {
    const t = setup();
    try {
      const job = t.tc.get("a", t.src, 160);
      await t.tick();
      const args = t.seen[0]!;
      expect(args.slice(args.indexOf("-protocol_whitelist"), args.indexOf("-protocol_whitelist") + 2)).toEqual(["-protocol_whitelist", "file"]);
      expect(args.indexOf("-protocol_whitelist")).toBeLessThan(args.indexOf("-i")); // an input option: before the file it applies to
      expect(args[args.indexOf("-i") + 1]).toBe(t.src);
      expect(args.slice(args.indexOf("-threads"), args.indexOf("-threads") + 2)).toEqual(["-threads", "2"]);
      t.gates[0]!();
      expect(await job).not.toBeNull();
    } finally {
      t.done();
    }
  });

  test("a full line is answered with null at once, without marking the song as failed", async () => {
    const t = setup({ concurrency: 1, maxQueue: 2 });
    try {
      const jobs = ["a", "b", "c"].map((id) => t.tc.get(id, t.src, 160)); // a runs, b and c wait
      await t.tick();
      expect(t.tc.queued).toBe(2);
      expect(await t.tc.get("d", t.src, 160)).toBeNull();
      expect(await t.tc.get("e", t.src, 160)).toBeNull();
      expect(t.tc.queued).toBe(2);
      for (let i = 0; i < 3; i++) {
        await t.tick();
        t.gates[i]!();
      }
      expect((await Promise.all(jobs)).every((p) => p !== null)).toBe(true);
      // The line is empty again, and "d" was never put on the failure list: it converts now.
      const d = t.tc.get("d", t.src, 160);
      await t.tick();
      t.gates[3]!();
      expect(await d).not.toBeNull();
      expect(t.tc.started).toBe(4);
    } finally {
      t.done();
    }
  });

  test("a queued job whose only request hung up never starts; one another request still wants does", async () => {
    const t = setup({ concurrency: 1 });
    try {
      const busy = t.tc.get("busy", t.src, 160);
      await t.tick();
      const gone = new AbortController();
      const one = t.tc.get("x", t.src, 160, null, gone.signal);
      const wanted = new AbortController();
      const stays = new AbortController();
      const first = t.tc.get("y", t.src, 160, null, wanted.signal);
      const second = t.tc.get("y", t.src, 160, null, stays.signal); // shares y's job
      await t.tick();
      expect(t.tc.queued).toBe(2);
      gone.abort();
      expect(await one).toBeNull();
      expect(t.tc.queued).toBe(1);
      wanted.abort(); // y still has its second request
      expect(await first).toBeNull();
      expect(t.tc.queued).toBe(1);
      t.gates[0]!();
      await busy;
      await t.tick();
      expect(t.seen).toHaveLength(2); // busy, then y: x was dropped before it started
      t.gates[1]!();
      expect(await second).not.toBeNull();
      expect(t.tc.started).toBe(2);
    } finally {
      t.done();
    }
  });

  test("a request with no signal keeps a queued job alive when the other requests for it hang up", async () => {
    const t = setup({ concurrency: 1 });
    try {
      const busy = t.tc.get("busy", t.src, 160);
      await t.tick();
      const gone = new AbortController();
      const hungUp = t.tc.get("z", t.src, 160, null, gone.signal);
      const stays = t.tc.get("z", t.src, 160); // no signal: waits for the result whatever the others do
      await t.tick();
      expect(t.tc.queued).toBe(1);
      gone.abort();
      expect(await hungUp).toBeNull();
      expect(t.tc.queued).toBe(1); // still queued: the signal-less request wants it
      t.gates[0]!();
      await busy;
      await t.tick();
      t.gates[1]!();
      expect(await stays).not.toBeNull();
      expect(t.seen).toHaveLength(2);
    } finally {
      t.done();
    }
  });

  test("a job that already runs is finished when its request hangs up, so the next one is a cache hit", async () => {
    const t = setup();
    try {
      const ctl = new AbortController();
      const req = t.tc.get("a", t.src, 160, null, ctl.signal);
      await t.tick();
      ctl.abort();
      expect(await req).toBeNull();
      t.gates[0]!();
      await t.tick();
      await t.tick();
      expect(await t.tc.get("a", t.src, 160)).not.toBeNull();
      expect(t.tc.started).toBe(1);
    } finally {
      t.done();
    }
  });
});

describe("the original sent in place of a conversion", () => {
  async function server(ffmpeg: string) {
    const s = testServer({ "A/B/01 - Song.wav": wav({ title: "Song", artist: "A", album: "B" }, 1000) }, { FFMPEG_PATH: ffmpeg });
    await s.ctx.scanner.scan();
    return { s, id: s.ctx.lib.listTracks({ limit: 1, offset: 0 }).items[0]!.id };
  }

  test("is not cached for a year (the same URL converts later); the converted copy and a plain original still are", async () => {
    const tools = mkdtempSync(join(tmpdir(), "blednify-cc-"));
    const bad = await server(fakeFfmpeg(tools, { fail: true, sleep: "0" }));
    try {
      const failed = await bad.s.app.request(`/api/tracks/${bad.id}/stream?kbps=96`);
      expect(failed.headers.get("x-stream-quality")).toMatch(/^original/);
      expect(failed.headers.get("cache-control")).toBe("private, max-age=60");
      await failed.arrayBuffer();
      // No conversion asked: the original is the answer, and stays cacheable.
      const plain = await bad.s.app.request(`/api/tracks/${bad.id}/stream`);
      expect(plain.headers.get("cache-control")).toMatch(/immutable/);
      await plain.arrayBuffer();
    } finally {
      bad.s.close();
    }
    const good = await server(fakeFfmpeg(tools, { sleep: "0" }));
    try {
      const ok = await good.s.app.request(`/api/tracks/${good.id}/stream?kbps=96`);
      expect(ok.headers.get("x-stream-quality")).toBe("aac-lc; kbps=96");
      expect(ok.headers.get("cache-control")).toMatch(/immutable/);
      await ok.arrayBuffer();
      // A file already at the asked rate is served as it is: that is the right answer for this URL, so it stays immutable.
      good.s.ctx.db.sql.query("UPDATE tracks SET lossless = 0, bitrate = 64 WHERE id = ?").run(good.id);
      const asIs = await good.s.app.request(`/api/tracks/${good.id}/stream?kbps=96`);
      expect(asIs.headers.get("x-stream-quality")).toBe("original; kbps=64");
      expect(asIs.headers.get("cache-control")).toMatch(/immutable/);
      await asIs.arrayBuffer();
    } finally {
      good.s.close();
      rmSync(tools, { recursive: true, force: true });
    }
  });
});
