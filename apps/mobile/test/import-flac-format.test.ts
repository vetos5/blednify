import { describe, expect, test } from 'bun:test';
import { flacFormat } from '../src/core/import/tags';
import { castMime } from '../src/core/player/cast-pure';

/** "fLaC", a STREAMINFO header, and the block up to its bit depth. */
function flac(rate: number, channels: number, depth: number, prefix: number[] = []) {
  const info = new Uint8Array(34);
  info[10] = rate >> 12;
  info[11] = (rate >> 4) & 0xff;
  info[12] = ((rate & 0x0f) << 4) | ((channels - 1) << 1) | ((depth - 1) >> 4);
  info[13] = ((depth - 1) & 0x0f) << 4;
  return new Uint8Array([...prefix, ...'fLaC'.split('').map((c) => c.charCodeAt(0)), 0x80, 0, 0, 34, ...info]);
}
const formatOf = (data: Uint8Array) => flacFormat({ size: data.length, read: async (offset, length) => data.subarray(offset, offset + length) });

describe('flacFormat', () => {
  test('reads a hi-res file, which Cast refuses', async () => {
    const format = (await formatOf(flac(192_000, 2, 24)))!;
    expect(format).toEqual({ sampleRate: 192_000, channels: 2, bitDepth: 24 });
    expect(castMime('audio/flac', null, format.channels, format.sampleRate, format.bitDepth)).toBeNull();
  });
  test('reads a CD-quality file, which Cast plays', async () => {
    expect(await formatOf(flac(44_100, 1, 16))).toEqual({ sampleRate: 44_100, channels: 1, bitDepth: 16 });
  });
  test('skips an ID3 tag in front', async () => {
    const id3 = [...'ID3'.split('').map((c) => c.charCodeAt(0)), 4, 0, 0, 0, 0, 0, 5, 1, 2, 3, 4, 5];
    expect((await formatOf(flac(96_000, 2, 24, id3)))?.sampleRate).toBe(96_000);
  });
  test('is null for another file', async () => {
    expect(await formatOf(new Uint8Array(40))).toBeNull();
  });
});
