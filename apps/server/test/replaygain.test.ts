import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { replayGainOf } from "../src/replaygain";
import { createApp, createContext } from "../src/app";
import { loadConfig } from "../src/config";
import type { Track } from "../src/library";
import { testServer, wav, type TestServer } from "./fixtures";

describe("replayGainOf", () => {
  const meta = (common: object, native: Record<string, { id: string; value: unknown }[]> = {}) =>
    ({ common, native }) as unknown as Parameters<typeof replayGainOf>[0];

  test("reads gain and peak, rounded", () => {
    const rg = replayGainOf(
      meta({
        replaygain_track_gain: { dB: -6.504, ratio: 0.47 },
        replaygain_track_peak: { dB: -0.1, ratio: 0.9876543 },
        replaygain_album_gain: { dB: 1.2, ratio: 1.1 },
        replaygain_album_peak: { dB: 0, ratio: 1 },
      }),
    );
    expect(rg).toEqual({ trackGain: -6.5, trackPeak: 0.987654, albumGain: 1.2, albumPeak: 1 });
  });

  test("absent or nonsense values are null", () => {
    expect(replayGainOf(meta({}))).toEqual({ trackGain: null, trackPeak: null, albumGain: null, albumPeak: null });
    const rg = replayGainOf(
      meta({
        replaygain_track_gain: { dB: Number.NaN, ratio: 1 },
        replaygain_track_peak: { dB: 0, ratio: 0 },
        replaygain_album_gain: { dB: 400, ratio: 1 },
        replaygain_album_peak: { dB: 0, ratio: 9999 },
      }),
    );
    expect(rg).toEqual({ trackGain: null, trackPeak: null, albumGain: null, albumPeak: null });
  });

  test("Opus R128 gains (Q7.8 against -23 LUFS) become ReplayGain dB", () => {
    const rg = replayGainOf(meta({}, { vorbis: [{ id: "R128_TRACK_GAIN", value: "-512" }, { id: "r128_album_gain", value: "256" }] }));
    expect(rg.trackGain).toBe(3); // -2 dB + 5
    expect(rg.albumGain).toBe(6);
  });

  test("a ReplayGain tag wins over R128", () => {
    const rg = replayGainOf(meta({ replaygain_track_gain: { dB: -8, ratio: 0.4 } }, { vorbis: [{ id: "R128_TRACK_GAIN", value: "0" }] }));
    expect(rg.trackGain).toBe(-8);
  });
});

describe("scanner and API", () => {
  let srv: TestServer;
  const get = async (id: string) => (await (await srv.app.request(`/api/tracks/${id}`)).json()) as Track;

  beforeAll(async () => {
    srv = testServer({
      "A/B/01 - Tagged.wav": wav({ title: "Tagged", artist: "A", album: "B", replayGain: { trackGain: "-6.50 dB", trackPeak: "0.987654", albumGain: "-7.25 dB", albumPeak: "1.000000" } }, 500),
      "A/B/02 - Plain.wav": wav({ title: "Plain", artist: "A", album: "B" }, 500),
    });
    await srv.ctx.scanner.scan();
  });
  afterAll(() => srv.close());

  test("the track API exposes the tags, null where a file has none", async () => {
    const items = srv.ctx.lib.listTracks({ limit: 10, offset: 0, sort: "title" }).items;
    const tagged = await get(items.find((t) => t.title === "Tagged")!.id);
    expect(tagged).toMatchObject({ rgTrackGain: -6.5, rgTrackPeak: 0.987654, rgAlbumGain: -7.25, rgAlbumPeak: 1 });
    const plain = await get(items.find((t) => t.title === "Plain")!.id);
    expect(plain).toMatchObject({ rgTrackGain: null, rgTrackPeak: null, rgAlbumGain: null, rgAlbumPeak: null });
  });

  test("the lists carry them too", async () => {
    const page = (await (await srv.app.request("/api/tracks?q=tagged")).json()) as { items: Track[] };
    expect(page.items[0]!.rgTrackGain).toBe(-6.5);
    const album = (await (await srv.app.request(`/api/albums/${srv.ctx.lib.listTracks({ limit: 1, offset: 0 }).items[0]!.albumId}`)).json()) as { tracks: Track[] };
    expect(album.tracks.map((t) => t.rgAlbumGain).sort()).toEqual([-7.25, null]);
  });
});

describe("upgrading a v3 database", () => {
  test("keeps ids and dates, and the next scan reads the tags once", async () => {
    const root = mkdtempSync(join(tmpdir(), "blednify-rg-"));
    const musicDir = join(root, "music");
    const dataDir = join(root, "data");
    mkdirSync(join(musicDir, "A/B"), { recursive: true });
    writeFileSync(
      join(musicDir, "A/B/01 - Tagged.wav"), wav({ title: "Tagged", artist: "A", album: "B", replayGain: { trackGain: "-3.00 dB", trackPeak: "0.5" } }, 500));
    const config = loadConfig({ MUSIC_DIR: musicDir, DATA_DIR: dataDir, NODE_ENV: "test", ALLOW_OPEN_WRITES: "1" });

    // A server from before this change: build the library, then take the new columns away and mark the schema v3.
    let ctx = createContext(config);
    await ctx.scanner.scan();
    const before = ctx.lib.listTracks({ limit: 10, offset: 0 }).items[0]!;
    ctx.db.sql.close();
    const raw = new Database(join(dataDir, "blednify.db"), { strict: true });
    for (const col of ["rg_track_gain", "rg_track_peak", "rg_album_gain", "rg_album_peak", "channels", "audio_metadata", "immersive", "composer"]) raw.exec(`ALTER TABLE tracks DROP COLUMN ${col}`);
    raw.exec("PRAGMA user_version = 3");
    raw.close();
    // The file is untouched (same size and mtime), so only the migration can make the scan read it again.

    ctx = createContext(config);
    try {
      const app = createApp(ctx);
      const upgraded = ctx.lib.listTracks({ limit: 10, offset: 0 }).items[0]!;
      expect(upgraded.id).toBe(before.id);
      expect(upgraded.addedAt).toBe(before.addedAt);
      expect(upgraded.rgTrackGain).toBeNull(); // not read yet
      const first = await ctx.scanner.scan();
      expect(first.total).toBe(1);
      const after = (await (await app.request(`/api/tracks/${before.id}`)).json()) as Track;
      expect(after).toMatchObject({ id: before.id, addedAt: before.addedAt, rgTrackGain: -3, rgTrackPeak: 0.5 });
      // once: the second scan finds nothing to read
      const second = await ctx.scanner.scan();
      expect(second).toMatchObject({ added: 0, removed: 0, total: 1 });
      expect(ctx.db.sql.query("SELECT COUNT(*) AS n FROM tracks WHERE mtime_ms = -1").get()).toEqual({ n: 0 });
    } finally {
      ctx.db.sql.close();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
