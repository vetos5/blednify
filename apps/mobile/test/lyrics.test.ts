// The pure part of lyrics (core/lyrics-pure.ts): LRC parsing, finding the line being sung, and what an LRCLIB or cached
// answer means. The storage, network and React parts of core/lyrics.ts are not covered here.
import { describe, expect, test } from 'bun:test';

import {
  activeLyricIndex,
  canReuseLocalAnswer,
  hasLyrics,
  lrclibGetParams,
  lyricsFromLrclibHit,
  lyricsFromText,
  MISS_RETRY_MS,
  NONE,
  parseLrc,
  pickLrclibHit,
  type LyricLine,
} from '../src/core/lyrics-pure';
import { mapLyrics } from '../src/core/subsonic';

describe('parseLrc', () => {
  test('reads timed lines in order', () => {
    expect(parseLrc('[00:01.50]one\n[00:03.00]two')).toEqual([
      { timeMs: 1500, text: 'one' },
      { timeMs: 3000, text: 'two' },
    ]);
  });

  test('reads minutes, two- and three-digit fractions, a colon separator and no fraction', () => {
    const l = parseLrc('[01:02.5]a\n[01:03.25]b\n[01:04.125]c\n[01:05:50]d\n[01:06]e');
    expect(l?.map((x) => x.timeMs)).toEqual([62_500, 63_250, 64_125, 65_500, 66_000]);
  });

  test('sorts lines given out of order', () => {
    expect(parseLrc('[00:05]b\n[00:01]a')?.map((l) => l.text)).toEqual(['a', 'b']);
  });

  test('a line with several time tags becomes one entry per tag', () => {
    expect(parseLrc('[00:10.00][00:20.00]chorus\n[00:15.00]verse')).toEqual([
      { timeMs: 10_000, text: 'chorus' },
      { timeMs: 15_000, text: 'verse' },
      { timeMs: 20_000, text: 'chorus' },
    ]);
  });

  test('[offset:] shifts every line (positive = earlier) and never goes below zero', () => {
    expect(parseLrc('[offset: +500]\n[00:00.20]a\n[00:02.00]b')).toEqual([
      { timeMs: 0, text: 'a' },
      { timeMs: 1500, text: 'b' },
    ]);
    expect(parseLrc('[OFFSET:-1000]\n[00:01.00]a')).toEqual([{ timeMs: 2000, text: 'a' }]);
  });

  test('metadata tags are not lines', () => {
    expect(parseLrc('[ar:Someone]\n[ti:Song]\n[00:01.00]hello')).toEqual([{ timeMs: 1000, text: 'hello' }]);
  });

  test('strips enhanced <mm:ss> word tags and trims', () => {
    expect(parseLrc('[00:01.00]  <00:01.00>Hel<00:01.40>lo <00:01.80>world  ')).toEqual([{ timeMs: 1000, text: 'Hello world', words: [{ timeMs: 1000, text: 'Hel' }, { timeMs: 1400, text: 'lo ' }, { timeMs: 1800, text: 'world' }] }]);
  });

  test('keeps empty timed lines (instrumental gaps) as long as one line has text', () => {
    expect(parseLrc('[00:01.00]sing\n[00:05.00]')).toEqual([
      { timeMs: 1000, text: 'sing' },
      { timeMs: 5000, text: '' },
    ]);
  });

  test('handles CRLF, CR and indented lines', () => {
    expect(parseLrc('[00:01.00]a\r\n[00:02.00]b\r[00:03.00]c\n   [00:04.00]d')?.map((l) => l.text)).toEqual(['a', 'b', 'c', 'd']);
  });

  test('is null without timed lines or without any text', () => {
    expect(parseLrc('just words\nmore words')).toBeNull();
    expect(parseLrc('')).toBeNull();
    expect(parseLrc('[00:01.00]\n[00:02.00]  ')).toBeNull();
    expect(parseLrc('[ar:Someone]')).toBeNull();
  });
});

describe('lyricsFromText', () => {
  test('LRC text gives synced lines and a plain copy without the time tags', () => {
    const l = lyricsFromText('[00:01.00]one\n[00:02.00]two', 'embedded');
    expect(l?.synced).toHaveLength(2);
    expect(l?.plain).toBe('one\ntwo');
    expect(l).toMatchObject({ instrumental: false, source: 'embedded' });
  });

  test('text that is not LRC stays plain, with "\\n" line breaks', () => {
    expect(lyricsFromText('line one\r\nline two\rline three', 'file')).toEqual({
      synced: null,
      plain: 'line one\nline two\nline three',
      instrumental: false,
      source: 'file',
    });
  });

  test('a leading byte-order mark is dropped, so a BOM file still parses as LRC', () => {
    expect(lyricsFromText('﻿[00:01.00]hi', 'file')?.synced).toEqual([{ timeMs: 1000, text: 'hi' }]);
  });

  test('time tags with no text fall back to plain text instead of nothing', () => {
    const l = lyricsFromText('[00:01.00]\n[00:02.00]', 'file');
    expect(l?.synced).toBeNull();
    expect(l?.plain).toBe('[00:01.00]\n[00:02.00]');
  });

  test('empty or blank text is no lyrics', () => {
    expect(lyricsFromText('', 'file')).toBeNull();
    expect(lyricsFromText('  \n\t ', 'file')).toBeNull();
    expect(lyricsFromText('﻿ ', 'file')).toBeNull();
  });
});

describe('activeLyricIndex', () => {
  const lines: LyricLine[] = [
    { timeMs: 1000, text: 'a' },
    { timeMs: 2000, text: 'b' },
    { timeMs: 2000, text: 'b2' },
    { timeMs: 4000, text: 'c' },
  ];

  test('is -1 before the first line and with no lines', () => {
    expect(activeLyricIndex(lines, 0)).toBe(-1);
    expect(activeLyricIndex(lines, 999)).toBe(-1);
    expect(activeLyricIndex([], 5000)).toBe(-1);
  });

  test('a line is active from its own time (inclusive) until the next one starts', () => {
    expect(activeLyricIndex(lines, 1000)).toBe(0);
    expect(activeLyricIndex(lines, 1999)).toBe(0);
    expect(activeLyricIndex(lines, 3999)).toBe(2);
    expect(activeLyricIndex(lines, 4000)).toBe(3);
  });

  test('lines at the same time: the later one wins', () => {
    expect(activeLyricIndex(lines, 2000)).toBe(2);
  });

  test('stays on the last line after it', () => {
    expect(activeLyricIndex(lines, 9_999_999)).toBe(3);
  });

  test('agrees with a linear scan at every 100 ms', () => {
    for (let t = 0; t <= 5000; t += 100) {
      let want = -1;
      lines.forEach((l, i) => {
        if (l.timeMs <= t) want = i;
      });
      expect(activeLyricIndex(lines, t)).toBe(want);
    }
  });
});

describe('hasLyrics', () => {
  test('true for synced lines or plain text, false for nothing, null or an instrumental marker', () => {
    expect(hasLyrics({ ...NONE, plain: 'x' })).toBe(true);
    expect(hasLyrics({ ...NONE, synced: [{ timeMs: 0, text: 'x' }] })).toBe(true);
    expect(hasLyrics(NONE)).toBe(false);
    expect(hasLyrics({ ...NONE, synced: [], plain: '' })).toBe(false);
    expect(hasLyrics({ ...NONE, instrumental: true })).toBe(false);
    expect(hasLyrics(null)).toBe(false);
    expect(hasLyrics(undefined)).toBe(false);
  });
});

describe('LRCLIB lookups', () => {
  test('exact-lookup query carries the album and the rounded duration only when known', () => {
    expect(lrclibGetParams({ title: 'T', artist: 'A', album: 'Al', durationMs: 215_600 })).toEqual({
      artist_name: 'A',
      track_name: 'T',
      album_name: 'Al',
      duration: '216',
    });
    expect(lrclibGetParams({ title: 'T', artist: 'A', album: 'Unknown Album', durationMs: 0 })).toEqual({ artist_name: 'A', track_name: 'T' });
    expect(lrclibGetParams({ title: 'T', artist: 'A', album: null, durationMs: -1 })).toEqual({ artist_name: 'A', track_name: 'T' });
  });

  test('search picks a hit within 5 s of the track, preferring synced lyrics', () => {
    const hits = [
      { duration: 200, plainLyrics: 'plain' },
      { duration: 204, syncedLyrics: '[00:01.00]x' },
      { duration: 260, syncedLyrics: '[00:01.00]too long' },
      { syncedLyrics: '[00:01.00]no duration' },
    ];
    expect(pickLrclibHit(hits, 200_000)).toBe(hits[1]);
    expect(pickLrclibHit(hits, 205_000)).toBe(hits[1]); // 5 s apart still counts
    expect(pickLrclibHit(hits, 209_500)).toBeNull(); // 5.5 s apart does not
    expect(pickLrclibHit(hits, 215_000)).toBeNull();
  });

  test('search accepts any hit when the track length is unknown, still synced first', () => {
    const hits = [{ plainLyrics: 'p' }, { syncedLyrics: '[00:01.00]s' }];
    expect(pickLrclibHit(hits, 0)).toBe(hits[1]);
    expect(pickLrclibHit([], 0)).toBeNull();
  });

  test('does not reorder the list it is given', () => {
    const hits = [{ duration: 10, plainLyrics: 'p' }, { duration: 10, syncedLyrics: '[00:01.00]s' }];
    pickLrclibHit(hits, 10_000);
    expect(hits[0].plainLyrics).toBe('p');
  });

  test('an entry becomes lyrics: nothing, instrumental, synced, plain', () => {
    expect(lyricsFromLrclibHit(null)).toBeNull();
    expect(lyricsFromLrclibHit({})).toBeNull();
    expect(lyricsFromLrclibHit({ instrumental: true, plainLyrics: 'ignored' })).toEqual({
      synced: null,
      plain: null,
      instrumental: true,
      source: 'lrclib',
    });
    const plain = lyricsFromLrclibHit({ plainLyrics: 'a\nb' });
    expect(plain).toEqual({ synced: null, plain: 'a\nb', instrumental: false, source: 'lrclib' });
  });

  test('a synced entry keeps LRCLIB\'s plain text when it has one, else the lines without times', () => {
    const synced = '[00:01.00]one\n[00:02.00]two';
    expect(lyricsFromLrclibHit({ syncedLyrics: synced, plainLyrics: ' One\nTwo \n' })?.plain).toBe('One\nTwo');
    const without = lyricsFromLrclibHit({ syncedLyrics: synced });
    expect(without?.plain).toBe('one\ntwo');
    expect(without?.synced).toHaveLength(2);
  });

  test('an unusable synced entry falls back to the plain one', () => {
    const l = lyricsFromLrclibHit({ syncedLyrics: '[00:01.00]', plainLyrics: 'words' });
    expect(l).toMatchObject({ synced: null, plain: 'words', source: 'lrclib' });
    expect(lyricsFromLrclibHit({ syncedLyrics: '[00:01.00]' })).toBeNull();
  });
});

describe('canReuseLocalAnswer', () => {
  const now = 1_000_000_000_000;
  const hit = { ...NONE, plain: 'x' };

  test('lyrics and "instrumental" are final, however old', () => {
    expect(canReuseLocalAnswer({ at: now - 400 * 86_400_000, lyrics: hit }, now)).toBe(true);
    expect(canReuseLocalAnswer({ at: 0, lyrics: { ...NONE, instrumental: true } }, now)).toBe(true);
  });

  test('a miss is kept for a week, then asked again', () => {
    expect(canReuseLocalAnswer({ at: now - MISS_RETRY_MS + 1, lyrics: NONE }, now)).toBe(true);
    expect(canReuseLocalAnswer({ at: now - MISS_RETRY_MS, lyrics: NONE }, now)).toBe(false);
  });
});

describe("a Subsonic server's lyrics (mapLyrics)", () => {
  const ok = { status: 'ok' as const };
  const lines = [
    { start: 3000, value: 'two' },
    { start: 1000, value: 'one' },
  ];

  test('synced lines are sorted by time and shifted by the offset (never below zero)', () => {
    const l = mapLyrics({ ...ok, lyricsList: { structuredLyrics: [{ synced: true, offset: 500, line: lines }] } });
    expect(l?.synced).toEqual([
      { timeMs: 500, text: 'one' },
      { timeMs: 2500, text: 'two' },
    ]);
    expect(l?.plain).toBe('two\none'); // plain keeps the server's order
    expect(mapLyrics({ ...ok, lyricsList: { structuredLyrics: [{ synced: true, offset: 5000, line: lines }] } })?.synced?.[0].timeMs).toBe(0);
  });

  test("word-time tags a server leaves in a synced line (Codetta passes enhanced LRC through) are dropped", () => {
    const l = mapLyrics({ ...ok, lyricsList: { structuredLyrics: [{ synced: true, line: [{ start: 5000, value: '<00:05.00>Second <00:05.50>line' }] }] } });
    expect(l?.synced).toEqual([{ timeMs: 5000, text: 'Second line' }]);
    expect(l?.plain).toBe('Second line');
  });

  test('prefers a synced version over an unsynced one that comes first', () => {
    const l = mapLyrics({
      ...ok,
      lyricsList: { structuredLyrics: [{ synced: false, line: [{ value: 'plain only' }] }, { synced: true, line: lines }] },
    });
    expect(l?.synced).toHaveLength(2);
  });

  test('an unsynced version is plain text', () => {
    const l = mapLyrics({ ...ok, lyricsList: { structuredLyrics: [{ synced: false, line: [{ value: 'a' }, { value: 'b' }] }] } });
    expect(l).toEqual({ synced: null, plain: 'a\nb', instrumental: false, source: 'embedded' });
  });

  test('falls back to the older getLyrics text, and to nothing', () => {
    expect(mapLyrics({ ...ok, lyrics: { value: '  words  ' } })).toMatchObject({ synced: null, plain: 'words' });
    expect(mapLyrics({ ...ok, lyrics: { value: '   ' } })).toBeNull();
    expect(mapLyrics({ ...ok, lyricsList: { structuredLyrics: [{ synced: true, line: [] }] } })).toBeNull();
    expect(mapLyrics(ok)).toBeNull();
  });
});
