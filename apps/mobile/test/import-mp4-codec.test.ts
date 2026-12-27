import { expect, test } from 'bun:test';

import { mp4Codec } from '../src/core/import/tags';

function box(name: string, ...body: Uint8Array[]): Buffer {
  const data = Buffer.concat(body);
  const header = Buffer.alloc(8);
  header.writeUInt32BE(data.length + 8);
  header.write(name, 4);
  return Buffer.concat([header, data]);
}

const codecOf = (data: Uint8Array) => mp4Codec({ size: data.length, read: async (offset, length) => data.subarray(offset, offset + length) });

test('an .m4a says whether it holds AAC or ALAC', async () => {
  const mp4 = (entry: string) => {
    const stsd = box('stsd', Buffer.alloc(8), box(entry, Buffer.alloc(28)));
    return Buffer.concat([box('ftyp'), box('moov', box('trak', box('mdia', box('minf', box('stbl', stsd)))))]);
  };
  expect(await codecOf(mp4('mp4a'))).toBe('aac');
  expect(await codecOf(mp4('alac'))).toBe('alac');
  expect(await codecOf(mp4('ac-3'))).toBeNull();
  expect(await codecOf(box('ftyp'))).toBeNull();
});
