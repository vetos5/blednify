import { expect, test } from 'bun:test';
import { readTags } from '../src/core/import/tags';

const read = (bytes: Buffer) => readTags({
  size: bytes.length,
  read: async (offset, length) => bytes.subarray(offset, offset + length),
});

test('TCOM keeps multiple ID3 values and repeated frames', async () => {
  const frame = (name: string) => {
    const text = Buffer.from(name);
    return Buffer.concat([Buffer.from('TCOM'), Buffer.from([0, 0, 0, text.length + 1, 0, 0, 3]), text]);
  };
  const frames = Buffer.concat([frame('A\0B'), frame('C')]);
  const mp3 = Buffer.concat([Buffer.from('ID3'), Buffer.from([4, 0, 0, 0, 0, 0, frames.length]), frames]);
  expect((await read(mp3)).composer).toBe('A; B; C');
});

test('repeated Vorbis COMPOSER tags survive import', async () => {
  const comment = (name: string) => {
    const text = Buffer.from('COMPOSER=' + name);
    return Buffer.concat([Buffer.from([text.length, 0, 0, 0]), text]);
  };
  const tags = Buffer.concat([Buffer.from([0, 0, 0, 0, 2, 0, 0, 0]), comment('A'), comment('B')]);
  const flac = Buffer.concat([Buffer.from('fLaC'), Buffer.from([132, 0, 0, tags.length]), tags]);
  expect((await read(flac)).composer).toBe('A; B');
});
