export type PlaylistEntry = { path?: string; title?: string; artist?: string; durationMs?: number };
type Matchable = { key: string; title: string; artist: string; durationMs: number };
type Candidate<T> = { track: T; path?: string | null };

function info(label: string): PlaylistEntry {
  const split = label.indexOf(' - ');
  return split < 0 ? { title: label.trim() } : { artist: label.slice(0, split).trim(), title: label.slice(split + 3).trim() };
}

function duration(value: string | undefined, multiplier: number): number | undefined {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n * multiplier : undefined;
}

function decodeXml(value: string): string {
  return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>|&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (raw, cdata: string | undefined, entity: string | undefined) => {
    if (cdata !== undefined) return cdata;
    const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
    if (!entity) return raw;
    if (entity[0] !== '#') return entities[entity] ?? raw;
    const n = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : raw;
  });
}

function xmlContents(xml: string, tag: string): string[] {
  const name = `(?:[\\w.-]+:)?${tag}`;
  return [...xml.matchAll(new RegExp(`<${name}(?:\\s[^<>]*)?>([\\s\\S]*?)<\\/${name}\\s*>`, 'gi'))].map((m) => m[1]);
}

export function parsePlaylist(text: string, extension: string): PlaylistEntry[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n?|\n/).map((line) => line.trim());
  if (extension === 'xspf') {
    const xml = text.replace(/<!--[\s\S]*?-->/g, '');
    const get = (track: string, tag: string) => {
      const value = xmlContents(track, tag)[0];
      return value ? decodeXml(value).trim() : undefined;
    };
    return xmlContents(xml, 'track').map((track) => ({
      path: get(track, 'location'), title: get(track, 'title'), artist: get(track, 'creator'),
      durationMs: duration(get(track, 'duration'), 1),
    })).filter((entry) => entry.path || entry.title);
  }
  if (extension === 'pls') {
    const rows = new Map<number, PlaylistEntry>();
    for (const line of lines) {
      const match = /^(file|title|length)(\d+)\s*=\s*(.*)$/i.exec(line);
      if (!match) continue;
      const index = Number(match[2]);
      const entry = rows.get(index) ?? {};
      const field = match[1].toLowerCase();
      if (field === 'file') entry.path = match[3];
      else if (field === 'title') Object.assign(entry, info(match[3]));
      else entry.durationMs = duration(match[3], 1000);
      rows.set(index, entry);
    }
    return [...rows.entries()].sort(([a], [b]) => a - b).map(([, entry]) => entry).filter((entry) => entry.path || entry.title);
  }
  if (extension !== 'm3u' && extension !== 'm3u8') return [];
  const entries: PlaylistEntry[] = [];
  let next: PlaylistEntry = {};
  for (const line of lines) {
    if (line.startsWith('#EXTINF:')) {
      const comma = line.indexOf(',');
      next = comma < 0 ? {} : { ...info(line.slice(comma + 1)), durationMs: duration(line.slice(8, comma), 1000) };
    } else if (line && !line.startsWith('#')) {
      entries.push({ ...next, path: line });
      next = {};
    }
  }
  return entries;
}

const fold = (value: string) => value.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

function pathParts(value: string): string[] {
  const normalized = value.replace(/\\/g, '/');
  const url = /^[a-z][a-z\d+.-]*:\/\//i.test(normalized);
  return (url ? normalized.split(/[?#]/, 1)[0] : normalized)
    .split('/').filter(Boolean).map((part) => {
      try { return fold(decodeURIComponent(part)); } catch { return fold(part); }
    });
}

export function matchPlaylist<T extends Matchable>(entries: PlaylistEntry[], catalog: Candidate<T>[]) {
  const paths = new Map<string, { track: T; parts: string[] }[]>();
  const titles = new Map<string, T[]>();
  const seen = new Set<string>();
  for (const { track, path } of catalog) {
    if (path) {
      const parts = pathParts(path);
      const name = parts.at(-1) ?? '';
      const list = paths.get(name) ?? [];
      list.push({ track, parts });
      paths.set(name, list);
    }
    if (seen.has(track.key)) continue;
    seen.add(track.key);
    const title = fold(track.title);
    const list = titles.get(title) ?? [];
    list.push(track);
    titles.set(title, list);
  }

  const tracks: T[] = [];
  const missing: PlaylistEntry[] = [];
  for (const entry of entries) {
    const parts = pathParts(entry.path ?? '');
    const name = parts.at(-1) ?? '';
    let score = 0;
    const best = new Map<string, T>();
    for (const candidate of paths.get(name) ?? []) {
      let length = 0;
      while (length < parts.length && length < candidate.parts.length && parts.at(-1 - length) === candidate.parts.at(-1 - length)) length++;
      if (length < score) continue;
      if (length > score) best.clear();
      score = length;
      best.set(candidate.track.key, candidate.track);
    }
    if (best.size === 1) {
      tracks.push(best.values().next().value!);
      continue;
    }
    const fallback = info(name.replace(/\.[^.]+$/, ''));
    const title = entry.title || fallback.title || '';
    const artist = entry.artist || fallback.artist;
    const matches = (titles.get(fold(title)) ?? []).filter((track) =>
      (!artist || fold(artist) === fold(track.artist)) &&
      (!entry.durationMs || Math.abs(track.durationMs - entry.durationMs) <= 2500));
    if (matches.length === 1) tracks.push(matches[0]);
    else missing.push(entry);
  }
  return { tracks, missing };
}
