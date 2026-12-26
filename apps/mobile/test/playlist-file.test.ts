import { expect, test } from 'bun:test';
import { matchPlaylist, parsePlaylist } from '../src/core/import/playlist-pure';

test('parses extended M3U, ordered PLS and namespaced XSPF', () => {
  expect(parsePlaylist('\uFEFF#EXTM3U\r\n#EXTINF:42,Artist - Song\r\nMusic/Song.flac', 'm3u8')).toEqual([
    { title: 'Song', artist: 'Artist', durationMs: 42000, path: 'Music/Song.flac' },
  ]);
  expect(parsePlaylist('[playlist]\nFile2=two.wav\nFile1=one.wav\nTitle1=A - One\nLength1=20', 'pls')).toEqual([
    { path: 'one.wav', title: 'One', artist: 'A', durationMs: 20000 }, { path: 'two.wav' },
  ]);
  expect(parsePlaylist('<x:track><x:title>One &amp; Two</x:title><x:creator><![CDATA[A & B]]></x:creator><x:duration>1234</x:duration></x:track>', 'xspf')).toEqual([
    { path: undefined, title: 'One & Two', artist: 'A & B', durationMs: 1234 },
  ]);
});

test('matches longest path suffix, then unambiguous metadata, and keeps missing songs and repeats', () => {
  const first = { key: 'a', title: 'One', artist: 'A', durationMs: 20000 };
  const second = { key: 'b', title: 'One', artist: 'B', durationMs: 40000 };
  const missing = { path: 'unavailable.wav' };
  const ambiguous = { path: 'one.wav' };
  const result = matchPlaylist([
    { path: 'file:///C:/Music/Disc%201/one.wav' },
    { path: 'wrong.wav', title: 'One', artist: 'B', durationMs: 41000 },
    missing, ambiguous,
    { path: 'D:\\new\\Disc 1\\one.wav' },
  ], [{ track: first, path: 'Collection/Disc 1/one.wav' }, { track: second, path: 'Collection/Disc 2/one.wav' }]);
  expect(result).toEqual({ tracks: [first, second, first], missing: [missing, ambiguous] });
});
