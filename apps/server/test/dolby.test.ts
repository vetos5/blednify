import { expect, test } from "bun:test";
import { dec3Info, eac3InMp4, rawEac3, trueHdAtmos } from "../src/dolby-bitstream";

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

test("TrueHD major sync rejects a spatial flag without a valid checksum", () => {
  const sync = Uint8Array.from([0xf8, 0x72, 0x6f, 0xba, 0, 0, 0, 0, 0xb7, 0x52, 0, 0, 0, 0, 0, 0, 0x40, 0x80,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  expect(trueHdAtmos(sync)).toBe(false);
  // CRC-16 polynomial 0x002d, initial zero, over the first 24 bytes.
  sync[26] = 0xcf;
  sync[27] = 0x32;
  expect(trueHdAtmos(sync)).toBe(true);
});
