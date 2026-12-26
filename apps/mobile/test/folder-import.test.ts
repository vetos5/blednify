import { expect, test } from 'bun:test';
import { folderRootName, getFolderSidecars, isPlaylistFile } from '../src/core/import/folder-pure';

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

test('playlist files are not songs, whatever type Android gives them', () => {
  expect(isPlaylistFile('mix.m3u', 'audio/x-mpegurl')).toBe(true);
  expect(isPlaylistFile('Mix.M3U8')).toBe(true);
  expect(isPlaylistFile('radio.pls', 'audio/x-scpls')).toBe(true);
  expect(isPlaylistFile('download', 'application/vnd.apple.mpegurl')).toBe(true);
  expect(isPlaylistFile('song.mp3', 'audio/mpeg')).toBe(false);
  expect(isPlaylistFile('m3u.flac')).toBe(false);
});
