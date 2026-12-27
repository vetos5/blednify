import { expect, test } from 'bun:test';
import { fromTtml, matchFile, MAX_TTML, parseIndex } from '../src/core/amll-pure';

const song = { title: 'Example', artist: 'The Testers', album: 'Demo', durationMs: 60000 };
const row = (file: string, id: string, artists = [song.artist]) => JSON.stringify({
  rawLyricFile: file, metadata: [['musicName', [song.title]], ['artists', artists], ['ncmMusicId', [id]], ['album', ['Demo']]],
});
const first = '1770000000000-101-00000001.ttml';
const last = '1770000000001-101-00000002.ttml';

test('exact normalized title and whole credit, latest revision of the same recording', () => {
  const index = parseIndex([row(first, '1'), 'bad', row(last, '1'), row('../other.ttml', '1')].join('\n'));
  expect(matchFile(index, { ...song, title: ' eXample ', artist: 'The  Testers' })).toBe(last);
  for (const change of [{ title: 'Example (Live)' }, { title: 'Éxample' }, { artist: 'Testers' }, { artist: 'The Testers feat. Another' }]) {
    expect(matchFile(index, { ...song, ...change })).toBeNull();
  }
  expect(matchFile(parseIndex(row(first, '1') + '\n' + row(last, '2')), song)).toBeNull();
  const duet = parseIndex(row(last, '1', [song.artist, 'B']));
  expect(matchFile(duet, song)).toBeNull();
  expect(matchFile(duet, { ...song, artist: 'The Testers, B' })).toBe(last);
});

const xml = `<tt xmlns:ttm="http://www.w3.org/ns/ttml#metadata" xmlns:itunes="urn:itunes">
  <head><metadata><translations><translation><text for="L2">Second</text></translation></translations></metadata></head>
  <body dur="01:00"><div>
    <p begin="0:00:01.20" end="4" ttm:agent="v2"><span begin="1.2" end="2">A</span> <span begin="2" end="3.55">B</span><span ttm:role="x-bg"><span begin="2.5" end="4">(C)</span></span><span ttm:role="x-translation">One &amp; two</span><span ttm:role="x-roman">a b</span></p>
    <p begin="4" end="6" ttm:agent="v1" itunes:key="L2"><span begin="4" end="6">D</span></p>
  </div></body></tt>`;

test('word and backing times, duet, inline and keyed translation, romanization', () => {
  const lyrics = fromTtml(xml, 60050);
  expect(lyrics?.synced).toMatchObject([
    { voice: 2, timeMs: 1200, endMs: 3550, text: 'A B', translation: 'One & two', romanized: 'a b',
      words: [{ text: 'A ', timeMs: 1200 }, { text: 'B', timeMs: 2000 }],
      back: { text: '(C)', words: [{ text: '(C)', timeMs: 2500 }], endMs: 4000 } },
    { voice: 1, timeMs: 4000, translation: 'Second' },
  ]);
});

test('duration mismatch, invalid cues, XML declarations of entities, excessive size and line-only files fail closed', () => {
  expect(fromTtml(xml, 62500)).toBeNull();
  expect(fromTtml(xml.replace(' dur="01:00"', ''), 3000)).toBeNull();
  expect(fromTtml(xml.replace('begin="2"', 'begin="8"'), 0)).toBeNull();
  expect(fromTtml('<!DOCTYPE tt [<!ENTITY t "test">]>' + xml, 0)).toBeNull();
  expect(fromTtml(xml.padEnd(MAX_TTML + 1), 0)).toBeNull();
  expect(fromTtml('<tt><body><p begin="0" end="1">Test</p></body></tt>', 0)).toBeNull();
  expect(fromTtml('<tt><body>', 0)).toBeNull();
});

test('a word that starts just before the one it follows is kept, at that time; a large step back rejects the file', () => {
  const line = (second: string) => `<tt><body dur="01:00"><div><p begin="1" end="6"><span begin="3" end="3">A</span> <span begin="${second}" end="4">B</span></p></div></body></tt>`;
  expect(fromTtml(line('2.9'), 0)?.synced?.[0].words).toMatchObject([{ timeMs: 3000 }, { text: 'B', timeMs: 3000 }]);
  expect(fromTtml(line('2'), 0)).toBeNull();
});

test('furigana: the base text is the word, timed by its readings', () => {
  const ruby = `<tt xmlns:tts="http://www.w3.org/ns/ttml#styling"><body dur="01:00"><div><p begin="1" end="6"><span tts:ruby="container"><span tts:ruby="base">風</span><span tts:ruby="textContainer"><span tts:ruby="text" begin="1" end="2">か</span><span tts:ruby="text" begin="2" end="3">ぜ</span></span></span><span begin="3" end="4">が</span></p></div></body></tt>`;
  expect(fromTtml(ruby, 0)?.synced?.[0]).toMatchObject({ text: '風が', endMs: 4000, words: [{ text: '風', timeMs: 1000 }, { text: 'が', timeMs: 3000 }] });
});
