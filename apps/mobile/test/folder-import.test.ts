import { expect, test } from 'bun:test';
import { folderRootName, getFolderSidecars } from '../src/core/import/folder-pure';

test('recorded SAF root names omit volume IDs', () => {
  expect(folderRootName('primary:Music')).toBe('Music');
  expect(folderRootName('39D4-305B:Albums')).toBe('Albums');
  expect(folderRootName('Music: Live')).toBe('Music: Live');
});

test('folder sidecars match multi-dot song names and prefer cover.jpg', () => {
  const files = new Map([['cover.jpg', 'front'], ['folder.jpg', 'folder'], ['song.live.lrc', 'words']]);
  expect(getFolderSidecars(files, 'Song.Live.FLAC')).toEqual({ cover: 'front', lyrics: 'words' });
  files.delete('cover.jpg');
  expect(getFolderSidecars(files, 'Another.mp3')).toEqual({ cover: 'folder', lyrics: undefined });
});
