import { expect, test } from 'bun:test';

import { readTags } from '../src/core/import/tags';

function box(name: string, ...body: Uint8Array[]): Buffer {
  const data = Buffer.concat(body);
  const header = Buffer.alloc(8);
  header.writeUInt32BE(data.length + 8);
  header.write(name, 4);
  return Buffer.concat([header, data]);
}

const read = (data: Uint8Array) => readTags({
  size: data.length,
  read: async (offset, length) => data.subarray(offset, offset + length),
});

test('local MP4 imports read Atmos and core channels from the audio sample description', async () => {
  const handler = Buffer.alloc(12);
  handler.write('soun', 8);
  const mp4 = (extension: number) => {
    const config = box('dec3', Uint8Array.of(0, 0, 0x20, 15, 0, extension, 12));
    const stsd = box('stsd', Buffer.alloc(8), box('ec-3', Buffer.alloc(28), config));
    return Buffer.concat([box('ftyp'), box('moov', box('trak', box('mdia',
      box('hdlr', handler), box('minf', box('stbl', stsd)))))]);
  };
  expect(await read(mp4(1))).toMatchObject({ codec: 'eac3', immersive: 'atmos', channels: 6 });
  expect(await read(mp4(0))).toMatchObject({ codec: 'eac3', immersive: null, channels: 6 });
});

test('local raw E-AC-3 imports distinguish JOC from plain 5.1', async () => {
  const frame = new Uint8Array(64);
  frame.set([0x0b, 0x77, 0, 31, 0x3f, 0x80]);
  expect(await read(frame)).toMatchObject({ codec: 'eac3', immersive: null, channels: 6, durationMs: 32 });
  // Byte-aligned EMDF at byte 12, version 0, payload ID 14, 2 payload bytes, primary protection.
  const fields = [[0x5838, 16], [8, 16], [0, 5], [14, 5], [1, 5], [4, 9], [0, 16], [0, 5], [4, 4], [0, 8]] as const;
  let bit = 96;
  for (const [value, width] of fields) {
    for (let i = width - 1; i >= 0; i--, bit++) frame[bit >> 3] |= ((value >> i) & 1) << (7 - bit % 8);
  }
  expect(await read(frame)).toMatchObject({ codec: 'eac3', immersive: 'atmos', channels: 6 });
});
