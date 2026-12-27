import { DOMParser, type Element } from '@xmldom/xmldom';

import { plainOf, type LyricLine, type LyricPart, type LyricWord, type Lyrics } from './lyrics-pure';

export const MAX_TTML = 256 * 1024;
/** Hand-timed words often start a few frames before the one they follow; a larger step back is a broken file. */
const MAX_STEP_BACK_MS = 500;
export type Song = { title: string; artist: string; album: string; durationMs: number };
type Entry = { file: string; artists: string[]; albums: string[]; ids: string[] };
export type Index = Map<string, Entry[]>;

const normalize = (s: string) => s.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
const filename = /^\d{10,13}-\d+-[a-zA-Z0-9]{8}\.ttml$/;

/** The raw index includes historical revisions, oldest first. Keep platform ids to distinguish recordings. */
export function parseIndex(jsonl: string): Index {
  const index: Index = new Map();
  for (const row of jsonl.split('\n')) {
    if (!row || row.length > 16384) continue;
    try {
      const { metadata, rawLyricFile: file } = JSON.parse(row);
      if (typeof file !== 'string' || !filename.test(file) || !Array.isArray(metadata)) continue;
      const meta = new Map<string, unknown>(metadata);
      const values = (key: string): string[] => {
        const list = meta.get(key);
        return Array.isArray(list) ? list.filter((s) => typeof s === 'string' && s.trim()) : [];
      };
      const ids = ['isrc', 'ncmMusicId', 'qqMusicId', 'appleMusicId', 'spotifyId']
        .flatMap((k) => values(k).map((v) => k + ':' + v));
      const entry = { file, ids, artists: values('artists').map(normalize), albums: values('album').map(normalize) };
      for (const title of new Set(values('musicName').map(normalize))) {
        const entries = index.get(title) ?? [];
        entries.push(entry);
        index.set(title, entries);
      }
    } catch {
      // Ignore a malformed record.
    }
  }
  return index;
}

export function matchFile(index: Index, song: Song): string | null {
  const artist = normalize(song.artist);
  if (!artist || artist === 'unknown artist') return null;
  const album = normalize(song.album);
  let matches = index.get(normalize(song.title))?.filter(({ artists }) =>
    [', ', '; ', ' & ', ' feat. '].some((sep) => artists.join(sep) === artist));
  if (!matches?.length) return null;
  if (matches.length > 1 && album && album !== 'unknown album') {
    const exact = matches.filter((e) => e.albums.includes(album));
    if (exact.length) matches = exact;
  }
  const latest = matches[matches.length - 1];
  // A newer submission is only a replacement when a recording id ties the two together.
  if (matches.some((e) => e !== latest && !e.ids.some((id) => latest.ids.includes(id)))) return null;
  return latest.file;
}

function time(value: string | null): number {
  if (!value || !/^(?:\d{1,3}:){0,2}\d{1,5}(?:\.\d{1,3})?$/.test(value)) throw new Error('Invalid timestamp');
  return Math.round(value.split(':').reduce((t, part) => t * 60 + Number(part), 0) * 1000);
}

const role = (e: Element) => e.getAttribute('ttm:role');
const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

function part(node: Element): LyricPart {
  const words: LyricWord[] = [];
  let text = '';
  let endMs: number | undefined;
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === 3) {
      const raw = child.nodeValue ?? '';
      // Newlines between indented tags are formatting. Literal spaces between spans belong to the previous word.
      if (!raw.trim() && /[\r\n]/.test(raw)) continue;
      const value = raw.replace(/\s+/g, ' ');
      text += value;
      if (words.length) words[words.length - 1].text += value;
    } else if (child.nodeType === 1) {
      const span = child as Element;
      if (span.localName !== 'span' || role(span)) continue;
      // Furigana: the word is the base text, and only its readings above it are timed.
      const ruby = span.getAttribute('tts:ruby') === 'container' ? Array.from(span.getElementsByTagName('span')) : null;
      const base = ruby?.find((s) => s.getAttribute('tts:ruby') === 'base');
      const timed = ruby?.filter((s) => s.hasAttribute('begin'));
      const value = ((ruby ? base?.textContent : span.textContent) ?? '').replace(/\s+/g, ' ');
      const startMs = time((timed ? timed[0] : span)?.getAttribute('begin') ?? null);
      endMs = time((timed ? timed[timed.length - 1] : span)?.getAttribute('end') ?? null);
      const previousMs = words.length ? words[words.length - 1].timeMs : 0;
      if (startMs > endMs || startMs < previousMs - MAX_STEP_BACK_MS) throw new Error('Invalid word order');
      const timeMs = Math.max(startMs, previousMs);
      if (value.trim()) words.push({ timeMs, text: value });
      else if (words.length) words[words.length - 1].text += value;
      text += value;
    }
  }
  return { text: clean(text), ...(words.length ? { words, endMs } : {}) };
}

/** Convert directly to the app model so simultaneous voices keep their own translation and backing words. */
export function fromTtml(xml: string, durationMs: number): Lyrics | null {
  if (!xml || xml.length > MAX_TTML || /<!\s*(?:DOCTYPE|ENTITY)/i.test(xml)) return null;
  try {
    const doc = new DOMParser({ onError: () => { throw new Error('Invalid XML'); } }).parseFromString(xml, 'application/xml');
    const root = doc.documentElement;
    if (root?.localName !== 'tt') return null;
    const body = root.getElementsByTagName('body')[0];
    if (!body) return null;
    const duration = body.hasAttribute('dur') ? time(body.getAttribute('dur')) : 0;
    if (duration && durationMs && Math.abs(duration - durationMs) > 2000) return null;
    const limit = durationMs ? durationMs + 2000 : duration || 24 * 3600_000;
    const extras = new Map<string, Partial<Pick<LyricLine, 'translation' | 'romanized'>>>();
    for (const tag of ['translation', 'transliteration']) {
      const field = tag === 'translation' ? 'translation' : 'romanized';
      const track = root.getElementsByTagName(tag)[0];
      if (!track) continue;
      for (const text of Array.from(track.getElementsByTagName('text'))) {
        const key = text.getAttribute('for');
        if (key) extras.set(key, { ...extras.get(key), [field]: clean(text.textContent ?? '') });
      }
    }
    const synced: LyricLine[] = [];
    for (const p of Array.from(body.getElementsByTagName('p'))) {
      const timeMs = time(p.getAttribute('begin'));
      const endMs = time(p.getAttribute('end'));
      if (timeMs > endMs || endMs > limit) return null;
      const line: LyricLine = { timeMs, endMs, ...part(p), ...extras.get(p.getAttribute('itunes:key') ?? '') };
      if (!line.text) continue;
      line.voice = p.getAttribute('ttm:agent') === 'v2' ? 2 : 1;
      for (const child of Array.from(p.childNodes)) {
        if (child.nodeType !== 1) continue;
        const span = child as Element;
        switch (role(span)) {
          case 'x-bg': line.back = part(span); break;
          case 'x-translation': line.translation ??= clean(span.textContent ?? ''); break;
          case 'x-roman': line.romanized ??= clean(span.textContent ?? ''); break;
        }
      }
      if ((line.endMs ?? 0) > limit || (line.back?.endMs ?? 0) > limit) return null;
      synced.push(line);
    }
    if (!synced.some((line) => line.words?.length)) return null;
    synced.sort((a, b) => a.timeMs - b.timeMs);
    return { source: 'amll', synced, plain: plainOf(synced), instrumental: false };
  } catch {
    return null;
  }
}
