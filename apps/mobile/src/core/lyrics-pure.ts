// The pure part of lyrics (core/lyrics.ts): LRC parsing, which line is being sung, and the rules for what an LRCLIB
// answer or a cached answer means. No storage, no network, no React, so it is unit-tested (test/lyrics.test.ts).

export type LyricWord = { timeMs: number; text: string };
export type LyricLine = { timeMs: number; text: string; words?: LyricWord[] };
export type Lyrics = {
  /** Time-synced lines sorted by time, or null when only plain text is known. */
  synced: LyricLine[] | null;
  /** Plain text with "\n" line breaks. */
  plain: string | null;
  /** The track is known to have no vocals. */
  instrumental: boolean;
  source: 'file' | 'embedded' | 'lrclib' | null;
};

export const NONE: Lyrics = { synced: null, plain: null, instrumental: false, source: null };


export const hasLyrics = (l: Lyrics | null | undefined): boolean => !!(l && (l.synced?.length || l.plain));

// --- LRC -------------------------------------------------------------------------------------

const WORD_TAG = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g;
export const stripWordTags = (line: string): string => line.replace(WORD_TAG, '');

const LINE_TAG = /^\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/;

/** Parses LRC, retaining enhanced word timestamps when present. */
export function parseLrc(text: string): LyricLine[] | null {
  let offset = 0;
  const out: LyricLine[] = [];
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const off = /^\s*\[offset:\s*([+-]?\d+)\s*\]/i.exec(raw);
    if (off) {
      offset = Number(off[1]);
      continue;
    }
    const times: number[] = [];
    let rest = raw.trimStart();
    for (let m = LINE_TAG.exec(rest); m; m = LINE_TAG.exec(rest)) {
      times.push(Number(m[1]) * 60_000 + Number(m[2]) * 1000 + (m[3] ? Number(m[3].padEnd(3, '0')) : 0));
      rest = rest.slice(m[0].length);
    }
    if (!times.length) continue;
    const line = stripWordTags(rest).trim();
    const tags = [...rest.matchAll(WORD_TAG)];
    for (const t of times) {
      const words: LyricWord[] = [];
      if (tags.length) {
        const prefix = rest.slice(0, tags[0].index).trimStart();
        if (prefix) words.push({ timeMs: Math.max(0, t - offset), text: prefix });
        tags.forEach((tag, i) => {
          const start = tag.index! + tag[0].length;
          let segment = rest.slice(start, tags[i + 1]?.index ?? rest.length);
          if (i === tags.length - 1) segment = segment.trimEnd();
          const timeMs = Number(tag[1]) * 60_000 + Number(tag[2]) * 1000 + (tag[3] ? Number(tag[3].padEnd(3, '0')) : 0);
          if (segment) words.push({ timeMs: Math.max(0, timeMs - offset + t - times[0]), text: segment });
        });
      }
      const valid = words.length > 0 && words.every((w, i) => i === 0 || w.timeMs >= words[i - 1].timeMs);
      out.push({ timeMs: Math.max(0, t - offset), text: line, ...(valid ? { words } : {}) });
    }
  }
  if (!out.some((l) => l.text)) return null;
  return out.sort((a, b) => a.timeMs - b.timeMs);
}

export function lyricsFromText(text: string, source: Lyrics['source']): Lyrics | null {
  const t = text.replace(/^﻿/, '').trim();
  if (!t) return null;
  const synced = /^\s*\[\d{1,3}:\d{1,2}/m.test(t) ? parseLrc(t) : null;
  if (synced) return { synced, plain: synced.map((l) => l.text).join('\n').trim(), instrumental: false, source };
  return { synced: null, plain: t.replace(/\r\n?/g, '\n'), instrumental: false, source };
}

/** Index of the line being sung at `positionMs` (-1 before the first line). */
export function activeLyricIndex(lines: readonly LyricLine[], positionMs: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].timeMs <= positionMs) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

// --- LRCLIB and the cache ----------------------------------------------------------------------------------------

export type Cached = { at: number; lyrics: Lyrics };

/** One entry of an LRCLIB answer (`/api/get` returns one, `/api/search` a list). */
export type LrclibHit = { instrumental?: boolean; plainLyrics?: string | null; syncedLyrics?: string | null; duration?: number };

/** A miss for an imported track is asked again after this long (a hit never is: the file's own tag doesn't change). */
export const MISS_RETRY_MS = 7 * 86_400_000;

/** Whether an imported track's cached answer is final: lyrics or "instrumental" always, a miss until it is a week old. */
export const canReuseLocalAnswer = (cached: Cached, now: number): boolean =>
  hasLyrics(cached.lyrics) || cached.lyrics.instrumental || now - cached.at < MISS_RETRY_MS;

type LrclibTrack = { title: string; artist: string; album?: string | null; durationMs: number };

/** Query for LRCLIB's exact lookup. The album and the duration (whole seconds) only narrow it when they are known. */
export function lrclibGetParams(t: LrclibTrack): Record<string, string> {
  const params: Record<string, string> = { artist_name: t.artist, track_name: t.title };
  if (t.album && t.album !== 'Unknown Album') params.album_name = t.album;
  if (t.durationMs > 0) params.duration = String(Math.round(t.durationMs / 1000));
  return params;
}

/** Best entry of a search answer: within 5 s of the track's length (any length when it is unknown), synced first. */
export function pickLrclibHit(hits: readonly LrclibHit[], durationMs: number): LrclibHit | null {
  const target = durationMs / 1000;
  return (
    hits
      .filter((h) => !target || (typeof h.duration === 'number' && Math.abs(h.duration - target) <= 5))
      .sort((a, b) => Number(!!b.syncedLyrics) - Number(!!a.syncedLyrics))[0] ?? null
  );
}

/** What an LRCLIB entry says: instrumental, synced (with LRCLIB's own plain text), plain only, or nothing (null). */
export function lyricsFromLrclibHit(hit: LrclibHit | null): Lyrics | null {
  if (!hit) return null;
  if (hit.instrumental) return { ...NONE, instrumental: true, source: 'lrclib' };
  const synced = hit.syncedLyrics ? lyricsFromText(hit.syncedLyrics, 'lrclib') : null;
  if (synced?.synced) return hit.plainLyrics ? { ...synced, plain: hit.plainLyrics.trim() } : synced;
  return hit.plainLyrics ? lyricsFromText(hit.plainLyrics, 'lrclib') : null;
}
