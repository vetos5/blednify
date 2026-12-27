// The pure part of lyrics (core/lyrics.ts): LRC parsing, which line is being sung, and the rules for what an LRCLIB
// answer or a cached answer means. No storage, no network, no React, so it is unit-tested (test/lyrics.test.ts).

export type LyricWord = { timeMs: number; text: string };
/** Words sung behind a line: a `[bg: …]` part of the file, or a bracketed tail such as "(hold on)". */
export type LyricPart = { text: string; words?: LyricWord[]; endMs?: number };
export type LyricLine = LyricPart & {
  timeMs: number;
  /** The second singer of a duet, only when the file marks it (`v2:`). Unmarked and `v1:` lines are 1. */
  voice?: 1 | 2;
  /** The whole line is background vocals. */
  bg?: boolean;
  back?: LyricPart;
  /** Only when the file has them: a second (and third) line at the same time, or a sidecar file. */
  romanized?: string;
  translation?: string;
};
export type Lyrics = {
  /** Time-synced lines sorted by time, or null when only plain text is known. */
  synced: LyricLine[] | null;
  /** Plain text with "\n" line breaks. */
  plain: string | null;
  /** The track is known to have no vocals. */
  instrumental: boolean;
  source: 'file' | 'embedded' | 'amll' | 'lrclib' | null;
};

/** What the Blednify server answers: its own line-timed lines and, when the file says more, the LRC text itself. */
export type ServerLyrics = Lyrics & { lrc?: string; translation?: string; romanized?: string };

export const NONE: Lyrics = { synced: null, plain: null, instrumental: false, source: null };

export const hasLyrics = (l: Lyrics | null | undefined): boolean => !!(l && (l.synced?.length || l.plain));

// --- LRC -------------------------------------------------------------------------------------

const WORD_TAG = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g;
export const stripWordTags = (line: string): string => line.replace(WORD_TAG, '');

const LINE_TAG = /^\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/;
const BG_PART = /^\[bg\s*:(.*)\]$/i;
const VOICE = /^v(\d{1,4})\s*:\s*/i;

const tagMs = (m: RegExpMatchArray): number => Number(m[1]) * 60_000 + Number(m[2]) * 1000 + (m[3] ? Number(m[3].padEnd(3, '0')) : 0);

/**
 * The text after a line's time tags: voice and background marks, then the words. Word tags are absolute times;
 * `shift` moves them with a repeated line or an offset. A tag with nothing after it ends the last word.
 */
function parseContent(content: string, shift: number): LyricPart & { voice?: 1 | 2; bg?: boolean; lead?: number } {
  let rest = content.trim();
  let bg = false;
  let voice: 1 | 2 | undefined;
  const v = VOICE.exec(rest);
  if (v) {
    voice = v[1] === '2' ? 2 : 1;
    rest = rest.slice(v[0].length);
  }
  const wrapped = BG_PART.exec(rest.trim());
  if (wrapped) {
    bg = true;
    rest = wrapped[1].trim();
  }
  const text = stripWordTags(rest).trim();
  const tags = [...rest.matchAll(WORD_TAG)];
  const words: LyricWord[] = [];
  let endMs: number | undefined;
  if (tags.length) {
    const prefix = rest.slice(0, tags[0].index).trimStart();
    if (prefix) words.push({ timeMs: Number.NaN, text: prefix });
    tags.forEach((tag, i) => {
      let segment = rest.slice(tag.index! + tag[0].length, tags[i + 1]?.index ?? rest.length);
      if (i === tags.length - 1) segment = segment.trimEnd();
      const timeMs = Math.max(0, tagMs(tag) + shift);
      if (segment.trim()) words.push({ timeMs, text: segment });
      else if (i === tags.length - 1 && words.length) endMs = timeMs;
      // A tag over a space: the space belongs to the word before it.
      else if (segment && words.length) words[words.length - 1].text += segment;
    });
  }
  const lead = tags.length ? tagMs(tags[0]) : undefined;
  return { text, ...(voice ? { voice } : {}), ...(bg ? { bg } : {}), ...(words.length ? { words, endMs } : {}), lead };
}

/** Words in order and timed; words before the first tag start with their line. Undefined when the tags make no sense. */
function validWords(words: LyricWord[] | undefined, lineMs: number): LyricWord[] | undefined {
  if (!words?.length) return undefined;
  const out = words.map((w) => (Number.isNaN(w.timeMs) ? { ...w, timeMs: lineMs } : w));
  return out.every((w, i) => i === 0 || w.timeMs >= out[i - 1].timeMs) ? out : undefined;
}

function lineAt(timeMs: number, content: string, shift: number): LyricLine {
  const { words: raw, endMs, lead: _lead, ...rest } = parseContent(content, shift);
  const words = validWords(raw, timeMs);
  return { timeMs, ...rest, ...(words ? { words, ...(endMs !== undefined ? { endMs } : {}) } : {}) };
}

/** Lines from a server that gives each line's start and text (Subsonic, Jellyfin); the text may still carry marks. */
export function linesFromTimed(entries: readonly { timeMs: number; text: string }[], offsetMs: number): LyricLine[] {
  return finishLines(entries.map((e) => lineAt(Math.max(0, e.timeMs - offsetMs), e.text, -offsetMs)));
}

/** Parses LRC, including word timestamps (`<mm:ss.xx>`), duet voices, background parts and translation lines. */
export function parseLrc(text: string): LyricLine[] | null {
  const raws = text.split(/\r\n|\r|\n/);
  let offset = 0;
  for (const raw of raws) {
    const off = /^\s*\[offset:\s*([+-]?\d+)\s*\]/i.exec(raw);
    if (off) offset = Number(off[1]);
  }
  const out: LyricLine[] = [];
  /** The lines the last timed row made, and its time tags: a `[bg: …]` row of its own belongs to them. */
  let last: { line: LyricLine; shift: number }[] = [];
  for (const raw of raws) {
    let rest = raw.trim();
    const times: number[] = [];
    for (let m = LINE_TAG.exec(rest); m; m = LINE_TAG.exec(rest)) {
      times.push(tagMs(m));
      rest = rest.slice(m[0].length).trimStart();
    }
    if (!times.length) {
      if (!BG_PART.test(rest)) continue;
      for (const { line, shift } of last) {
        const part = parseContent(rest, shift);
        const words = validWords(part.words, line.timeMs);
        if (part.text) line.back = { text: part.text, ...(words ? { words, ...(part.endMs !== undefined ? { endMs: part.endMs } : {}) } : {}) };
      }
      continue;
    }
    // Word tags are written for one of the repeats: the latest one that does not start after the first word.
    const { lead } = parseContent(rest, 0);
    const base = lead === undefined ? times[0] : Math.max(...times.filter((t) => t <= lead), Math.min(...times));
    last = times.map((t) => {
      const timeMs = Math.max(0, t - offset);
      const shift = t - base - offset;
      const line = lineAt(timeMs, rest, shift);
      out.push(line);
      return { line, shift };
    });
  }
  if (!out.some((l) => l.text)) return null;
  return finishLines(out);
}

/**
 * Puts lines in time order and reads what their layout says: rows sharing a time are a translation (and a
 * romanisation) when the file does that throughout, a background row joins its line, and a bracketed tail or a
 * fully bracketed line is background vocals. Running it twice changes nothing.
 */
export function finishLines(lines: readonly LyricLine[]): LyricLine[] {
  const sorted = [...lines].sort((a, b) => a.timeMs - b.timeMs);
  const groups: LyricLine[][] = [];
  for (const line of sorted) {
    const group = groups[groups.length - 1];
    if (group && group[0].timeMs === line.timeMs) group.push(line);
    else groups.push([line]);
  }
  const unmarked = (l: LyricLine) => !!l.text && !l.bg && !l.voice && !/^[(（]/.test(l.text);
  const sung = groups.filter((g) => g.some((l) => l.text)).length;
  const paired = groups.filter((g) => g.filter(unmarked).length > 1).length;
  // One accidental repeat of a time in a whole song is two lines, not a translation.
  const translated = paired > 0 && paired >= sung * 0.3;

  const out: LyricLine[] = [];
  for (const group of groups) {
    let rows = group;
    const main = rows.find((l) => l.text && !l.bg);
    if (main) {
      const behind = rows.filter((l) => l !== main && l.bg && l.text && !l.voice);
      if (behind.length && !main.back) {
        const { text, words, endMs } = behind[0];
        main.back = { text, ...(words ? { words } : {}), ...(endMs !== undefined ? { endMs } : {}) };
        rows = rows.filter((l) => l !== behind[0]);
      }
    }
    const [first, ...others] = translated ? rows.filter(unmarked) : [];
    if (first && others.length) {
      const texts = others.map((l) => l.text).filter((t, i, all) => t !== first.text && all.indexOf(t) === i);
      if (texts.length > 1) first.romanized = texts.shift();
      if (texts.length) first.translation = texts.join('\n');
      rows = rows.filter((l) => !others.includes(l));
    }
    out.push(...rows.map(splitBackground));
  }
  return out;
}

const BRACKETED = /^(\([^()]*\)|（[^（）]*）)$/;
const TAIL = /^(.*[^\s(（])\s*(\([^()]+\)|（[^（）]+）)$/;

function splitBackground(line: LyricLine): LyricLine {
  if (line.bg || !line.text) return line;
  if (BRACKETED.test(line.text)) return { ...line, bg: true };
  const tail = line.back ? null : TAIL.exec(line.text);
  if (!tail) return line;
  if (!line.words) return { ...line, text: tail[1], back: { text: tail[2] } };
  const at = line.words.findIndex((w) => /^\s*[(（]/.test(w.text));
  const after = line.words.slice(at);
  // The bracket opens in the middle of a timed piece: leave the line as it is.
  if (at < 1 || after.map((w) => w.text).join('').trim() !== tail[2]) return line;
  const { endMs, ...head } = line;
  return { ...head, text: tail[1], words: line.words.slice(0, at), back: { text: tail[2], words: after, ...(endMs !== undefined ? { endMs } : {}) } };
}

/** Adds a sidecar's lines under the lines they were sung with (within 0.3 s). */
export function attachLines(lines: readonly LyricLine[], lrc: string, field: 'translation' | 'romanized'): LyricLine[] {
  const other = parseLrc(lrc)?.filter((l) => l.text);
  if (!other) return [...lines];
  const used = new Set<number>();
  return lines.map((line) => {
    if (!line.text || line[field]) return line;
    let best = -1;
    other.forEach((o, i) => {
      if (used.has(i) || Math.abs(o.timeMs - line.timeMs) > 300) return;
      if (best < 0 || Math.abs(o.timeMs - line.timeMs) < Math.abs(other[best].timeMs - line.timeMs)) best = i;
    });
    if (best < 0 || other[best].text === line.text) return line;
    used.add(best);
    return { ...line, [field]: other[best].text };
  });
}

const textOf = (l: LyricLine): string => (l.back ? `${l.text} ${l.back.text}` : l.text);
export const plainOf = (lines: readonly LyricLine[]): string => lines.map(textOf).join('\n').replace(/\n{3,}/g, '\n\n').trim();

export function lyricsFromText(text: string, source: Lyrics['source']): Lyrics | null {
  const t = text.replace(/^\uFEFF/, '').trim();
  if (!t) return null;
  const synced = /^\s*\[\d{1,3}:\d{1,2}/m.test(t) ? parseLrc(t) : null;
  if (synced) return { synced, plain: plainOf(synced), instrumental: false, source };
  return { synced: null, plain: t.replace(/\r\n?/g, '\n'), instrumental: false, source };
}

/** A server's answer as the app keeps it: word times and marks read from the LRC text when it sends it. */
export function lyricsFromServer({ lrc, translation, romanized, ...lyrics }: ServerLyrics): Lyrics {
  const parsed = lrc ? parseLrc(lrc) : null;
  // A server from before `lrc` leaves duet marks (`v1:`) in the text of its lines.
  let synced = parsed ?? (lyrics.synced ? linesFromTimed(lyrics.synced, 0) : null);
  if (!synced) return lyrics;
  if (romanized) synced = attachLines(synced, romanized, 'romanized');
  if (translation) synced = attachLines(synced, translation, 'translation');
  return { ...lyrics, synced, plain: (parsed && lyrics.source !== 'lrclib') || synced.some((l) => l.voice) ? plainOf(synced) : lyrics.plain };
}

// --- While it plays ------------------------------------------------------------------------------------------------

/** The lines with the song's own timing nudge applied (positive = the lyrics come later). */
export function shiftLines(lines: readonly LyricLine[], ms: number): LyricLine[] {
  const part = <T extends LyricPart>(p: T): T => ({
    ...p,
    ...(p.words ? { words: p.words.map((w) => ({ ...w, timeMs: w.timeMs + ms })) } : {}),
    ...(p.endMs !== undefined ? { endMs: p.endMs + ms } : {}),
  });
  return lines.map((l) => ({ ...part(l), timeMs: l.timeMs + ms, ...(l.back ? { back: part(l.back) } : {}) }));
}

/** The longest the last word of a line takes when the file does not say where it ends. */
const LAST_WORD_MS = 1500;

/** When each word starts and ends; `nextMs` is when the next line begins. */
export function wordSpans(part: LyricPart, nextMs: number | undefined): { start: number; end: number }[] {
  const words = part.words ?? [];
  return words.map(({ timeMs: start }, i) => {
    let end = words[i + 1]?.timeMs ?? part.endMs ?? start + LAST_WORD_MS;
    if (i === words.length - 1 && part.endMs === undefined && nextMs !== undefined) end = Math.min(end, nextMs);
    return { start, end: Math.max(end, start + 1) };
  });
}

const VOWELS = /[aeiouyàáâãäåæèéêëìíîïòóôõöøùúûüýÿœąęіїєаеиоуюяыэё]+/gi;
/** Written one sound per character: kana, Han, Thai, Hangul. */
const PER_CHARACTER = /[\u0e01-\u0e2e\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff]/g;

/** Roughly how long a word takes to sing, in syllables. */
function syllables(word: string): number {
  const characters = word.match(PER_CHARACTER)?.length ?? 0;
  if (characters) return characters;
  const letters = word.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
  // One-syllable words are not all alike: "through" takes longer than "a".
  return Math.max(1, word.match(VOWELS)?.length ?? 0) + Math.min(letters, 8) * 0.06;
}

/** The pieces a line without word times is lit in: its words, or characters where the script has no spaces. */
function pieces(text: string): string[] {
  return (text.match(/\S+\s*/g) ?? []).flatMap((word) => {
    const chars = [...word];
    return chars.length > 1 && /[\u0e01-\u0e2e\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/.test(word)
      ? (word.match(/[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff][^\p{L}\p{N}]*|[^\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]+/gu) ?? [word])
      : [word];
  });
}

/** The fastest and slowest singing assumed, per syllable. */
const PACE_MIN_MS = 90;
const PACE_MAX_MS = 700;
/** The last syllable of a phrase is held: it takes this many more. */
const HELD = 1;
/** A line is sung a little before the next one begins. */
const BREATH = 0.94;

/**
 * Word times for the lines that have none, guessed from the line's own time, the next line's and the words' length.
 * Most lyrics only say when a line starts. The song's own pace (most of its lines follow each other closely) tells a
 * slow line from a line with a long pause after it. Lines with real word times are left alone.
 */
export function guessWords(lines: readonly LyricLine[]): LyricLine[] {
  const gaps = lines.map((l, i) => (lines.slice(i + 1, i + 8).find((n) => n.timeMs > l.timeMs)?.timeMs ?? Number.POSITIVE_INFINITY) - l.timeMs);
  const parts = lines.map((l) => (l.words || !l.text ? [] : pieces(l.text)));
  const backs = lines.map((l, i) => (parts[i].length && l.back && !l.back.words ? pieces(l.back.text) : []));
  const weigh = (list: readonly string[]) => list.map((w, j) => syllables(w) + (j === list.length - 1 ? HELD : 0));
  const weights = parts.map((p, i) => [...weigh(p), ...weigh(backs[i])].reduce((n, w) => n + w, 0));
  const paces = weights.flatMap((w, i) => (w >= 3 && Number.isFinite(gaps[i]) ? [gaps[i] / w] : [])).sort((a, b) => a - b);
  // The middle line, plus some room: a line sung slower than most should not finish early.
  const pace = Math.min(PACE_MAX_MS, Math.max(PACE_MIN_MS, (paces[paces.length >> 1] ?? 300) * 1.15));
  return lines.map((line, i) => {
    if (!parts[i].length) return line;
    const length = Math.min(gaps[i] * BREATH, weights[i] * pace);
    let at = line.timeMs;
    const time = (list: string[]): LyricWord[] => {
      const shares = weigh(list);
      return list.map((text, j) => {
        const word = { timeMs: Math.round(at), text };
        at += (shares[j] / weights[i]) * length;
        return word;
      });
    };
    const words = time(parts[i]);
    const endMs = Math.round(at);
    if (!backs[i].length) return { ...line, words, endMs };
    const behind = time(backs[i]);
    return { ...line, words, endMs, back: { ...line.back!, words: behind, endMs: Math.round(at) } };
  });
}

/** Scripts written without spaces, where a line may break between any two pieces. */
const NO_SPACES = /[\u0e00-\u0e7f\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]$/;
const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;

/**
 * Timed pieces (often syllables) gathered into the words a line may wrap between. Null for right-to-left text, which
 * a row of separate words would put in the wrong order.
 */
export function groupWords(words: readonly LyricWord[]): { indices: number[]; space: boolean }[] | null {
  if (words.some((w) => RIGHT_TO_LEFT.test(w.text))) return null;
  const groups: { indices: number[]; space: boolean }[] = [];
  let open = false;
  words.forEach((w, i) => {
    if (open && !/^\s/.test(w.text)) groups[groups.length - 1].indices.push(i);
    else {
      if (/^\s/.test(w.text) && groups.length) groups[groups.length - 1].space = true;
      groups.push({ indices: [i], space: false });
    }
    const spaced = /\s$/.test(w.text);
    groups[groups.length - 1].space = spaced;
    open = !spaced && !NO_SPACES.test(w.text.trim());
  });
  return groups;
}

export type LineRange = { from: number; to: number };
export const MAX_SHARED_LINES = 6;

/** A tap while picking lines to share: the range stays one run of at most `MAX_SHARED_LINES` neighbours. */
export function pickLine(range: LineRange | null, i: number): LineRange | null {
  if (!range) return { from: i, to: i };
  const { from, to } = range;
  if (from === to && i === from) return null;
  if (i === from) return { from: from + 1, to };
  if (i === to) return { from, to: to - 1 };
  if (i > from && i < to) return { from, to: i };
  const next = { from: Math.min(from, i), to: Math.max(to, i) };
  return next.to - next.from < MAX_SHARED_LINES ? next : { from: i, to: i };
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

export type Cached = { at: number; v?: number; lyrics: Lyrics };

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

// --- The share card --------------------------------------------------------------------------------------------------

/**
 * The largest type at which `lines` fit a box `width` × `height`, estimated from their length (the card is drawn
 * once and captured, so there is nothing to measure twice). Line height is 1.25, lines are half a line apart.
 */
export function cardFontSize(lines: readonly string[], width: number, height: number, max: number, min = max * 0.4): number {
  for (let size = max; size > min; size -= 1) {
    // Bold type averages a little over half its size per character; a CJK character is as wide as it is tall.
    const rows = lines.reduce((n, line) => {
      let w = 0;
      for (const ch of line) w += ch >= '⺀' ? 1 : 0.56;
      return n + Math.max(1, Math.ceil((w * size) / (width * 0.95)));
    }, 0);
    if (rows * size * 1.25 + (lines.length - 1) * size * 0.4 <= height) return size;
  }
  return min;
}
