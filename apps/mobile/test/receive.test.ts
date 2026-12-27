import { expect, test } from 'bun:test';
import { receivedPath } from '../src/core/import/receive-pure';

test('received songs retain only the browser-relative path', () => {
  expect(receivedPath('uuid/Album/Disc 1/夜.flac')).toBe('Album/Disc 1/夜.flac');
  expect(receivedPath('uuid/song.mp3')).toBe('song.mp3');
});
