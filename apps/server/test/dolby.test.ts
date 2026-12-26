import { expect, test } from "bun:test";
import { testServer } from "./fixtures";
import { trueHdInMatroska } from "../src/matroska-dolby";
import { dec3Info, eac3InMp4, rawAc4, rawEac3, trueHdAtmos } from "../src/dolby-bitstream";

function box(type: string, ...parts: Uint8Array[]): Buffer {
  const payload = Buffer.concat(parts);
  const header = Buffer.alloc(8);
  header.writeUInt32BE(payload.length + 8);
  header.write(type, 4, "ascii");
  return Buffer.concat([header, payload]);
}

test("dec3 requires a nonzero type-A complexity index and follows dependent stream entries", async () => {
  const base = [0, 0, 0x20, 15, 2, 2]; // 5.1 core plus a surround pair
  expect(dec3Info(Uint8Array.from([...base, 1, 12]))).toEqual({ channels: 8, immersive: "atmos" });
  expect(dec3Info(Uint8Array.from([...base, 0, 12]))?.immersive).toBeNull();
  expect(dec3Info(Uint8Array.from([...base, 1, 0]))?.immersive).toBeNull();
  expect(dec3Info(Uint8Array.from([...base, 1]))?.immersive).toBeNull();

  const handler = Buffer.alloc(12);
  handler.write("soun", 8);
  const stsd = box("stsd", Buffer.alloc(8), box("ec-3", Buffer.alloc(28), box("dec3", Uint8Array.from([...base, 1, 12]))));
  const file = Buffer.concat([box("mdat", Buffer.alloc(500)), box("moov", box("trak",
    box("mdia", box("hdlr", handler), box("minf", box("stbl", stsd)))))]);
  expect(await eac3InMp4({ size: file.length, read: async (at, len) => file.subarray(at, at + len) }))
    .toEqual({ channels: 8, immersive: "atmos" });
});

test("raw E-AC-3 requires a bounded EMDF JOC payload, including at a non-byte boundary", () => {
  const frame = new Uint8Array(64);
  frame.set([0x0b, 0x77, 0, 31, 0x3f, 0x80]);
  expect(rawEac3(frame)?.immersive).toBeNull();
  let bit = 103;
  const put = (value: number, count: number) => {
    for (let i = count - 1; i >= 0; i--, bit++) frame[bit >> 3]! |= ((value >> i) & 1) << (7 - bit % 8);
  };
  put(0x5838, 16);
  put(8, 16); // EMDF payload bytes, including padding
  put(0, 5); // version and key
  put(14, 5); // JOC
  put(1, 5); // no optional fields, discard_unknown_payload = 1
  put(4, 9); // two bytes, variable-length continuation = 0
  put(0, 16);
  put(0, 5); // container end
  put(4, 4); // 8 bits of primary protection
  put(0, 8);
  expect(rawEac3(frame)).toMatchObject({ channels: 6, immersive: "atmos", sampleRate: 48000 });
  expect(rawEac3(frame.subarray(0, 20))).toBeNull();
});

test("TrueHD Atmos requires a valid major sync on the first Matroska audio track", async () => {
  const sync = Uint8Array.from([0xf8, 0x72, 0x6f, 0xba, 0, 0, 0, 0, 0xb7, 0x52, 0, 0, 0, 0, 0, 0, 0x40, 0x80,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  expect(trueHdAtmos(sync)).toBe(false);
  // CRC-16 polynomial 0x002d, initial zero, over the first 24 bytes.
  sync[26] = 0xcf;
  sync[27] = 0x32;
  expect(trueHdAtmos(sync)).toBe(true);

  const element = (id: number[], ...parts: Uint8Array[]) => {
    const body = Buffer.concat(parts);
    if (body.length >= 127) throw new Error("test element is too large");
    return Buffer.concat([Uint8Array.from([...id, 0x80 | body.length]), body]);
  };
  const track = (n: number) => element([0xae],
    element([0xd7], Uint8Array.of(n)), element([0x83], Uint8Array.of(2)), element([0x86], Buffer.from("A_TRUEHD")));
  const mkv = (n: number) => element([0x18, 0x53, 0x80, 0x67],
    element([0x16, 0x54, 0xae, 0x6b], track(1), track(2)),
    element([0x1f, 0x43, 0xb6, 0x75], element([0xa3], Uint8Array.of(0x80 | n, 0, 0, 0), sync)));
  const detected = (bytes: Buffer) => trueHdInMatroska({
    size: bytes.length, read: async (at, len) => bytes.subarray(at, at + len),
  });
  expect(await detected(mkv(1))).toBe(true);
  expect(await detected(mkv(2))).toBe(false);
});


test("plain raw AC-4 sync headers establish timing without implying an immersive presentation", () => {
  // AC40, 8-byte payload, version 2, 48 kHz, 25 fps (frame rate index 2).
  const frame = Buffer.from([0xac, 0x40, 0, 8, 0x80, 0x04, 0x80, 0, 0, 0, 0, 0]);
  const bytes = Buffer.concat([frame, frame, frame]);
  expect(rawAc4(bytes)).toMatchObject({ sampleRate: 48000, bitrate: 2400 });
  expect(rawAc4(bytes)?.duration).toBeCloseTo(0.12);
  expect(rawAc4(bytes.subarray(0, 14))).toBeNull();
});


/** Eight synthetic AC-4 I-frames with a stereo presentation and one presentation substream.
 * In the substream's additional data the first bit is dolby_atmos_indicator (ETSI TS 103 190-2).
 * The fixture contains no coded audio.
 */
function ac4Presentation(atmos: boolean): Buffer {
  return Buffer.concat(Array.from({ length: 8 }, (_, i) => Buffer.from([
    0xac, 0x40, 0, 16, 0x80, 0x04 + 16 * i, 0xb3, 0, 0, 0, 0x0e, 0x24, 0x80,
    atmos ? 0x80 : 0, 0, 0, 0, 0, 0, 0,
  ])));
}

test("the scanner indexes plain AC-4 without ffprobe", async () => {
  const s = testServer({ "Plain.ac4": ac4Presentation(false) }, { FFPROBE_PATH: "/missing/ffprobe" });
  try {
    await s.ctx.scanner.scan();
    expect(s.ctx.lib.listTracks({ limit: 1, offset: 0 }).items[0])
      .toMatchObject({ codec: "ac4", mimeType: "audio/ac4", immersive: null, durationMs: 320 });
  } finally {
    s.close();
  }
});

test.skipIf(!Bun.which("mediainfo"))("AC-4 Atmos is read from the presentation and exposed in the API", async () => {
  const s = testServer({ "Objects.ac4": ac4Presentation(true) }, { FFPROBE_PATH: "/missing/ffprobe" });
  try {
    await s.ctx.scanner.scan();
    const track = s.ctx.lib.listTracks({ limit: 1, offset: 0 }).items[0]!;
    const res = await s.app.request(`/api/tracks/${track.id}`);
    expect(await res.json()).toMatchObject({ codec: "ac4", channels: 2, immersive: "atmos" });
  } finally {
    s.close();
  }
});
