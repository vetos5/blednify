import { absUri } from './paths';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';
import { createMMKV } from 'react-native-mmkv';
import { useStore } from 'zustand';

import { lookupAmll } from './amll';
import { apiGet } from './api';
import { openReader } from './import/importer';
import { useLyricsOffset } from './lyrics-prefs';
import { progressStore } from './player/store';
import { readTags } from './import/tags';
import { isBlednifyServer, settingsStore, useServerBase } from './settings';
import {
  activeLyricIndex,
  canReuseLocalAnswer,
  hasLyrics,
  lrclibGetParams,
  lyricsFromLrclibHit,
  lyricsFromServer,
  lyricsFromText,
  NONE,
  pickLrclibHit,
  shiftLines,
} from './lyrics-pure';
import type { Cached, LrclibHit, LyricLine, Lyrics, ServerLyrics } from './lyrics-pure';
import type { AppTrack } from './types';

export { activeLyricIndex, hasLyrics, parseLrc } from './lyrics-pure';
export type { LyricLine, LyricPart, Lyrics } from './lyrics-pure';

/** Lyrics are kept apart from settings: a few KB each, read back when the server is unreachable. */
const cache = createMMKV({ id: 'blednify-lyrics' });
const LRCLIB = 'https://lrclib.net';
const ONLINE_TIMEOUT_MS = 8_000;

function readCache(key: string): Cached | null {
  const raw = cache.getString(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Cached;
  } catch {
    return null;
  }
}

/** 2: word times, duet and background marks. Older entries of a file's own tag are read from the file again. */
const CACHE_VERSION = 2;

/** Entries kept. On web the cache lives in localStorage (about 5 MB per site, shared with the player). */
const CACHE_CAP = Platform.OS === 'web' ? 300 : 3000;
let writesSincePrune = Number.POSITIVE_INFINITY;

/** Drops the oldest entries once the cache passes its cap (checked on the first write, then every 50). */
function pruneCache() {
  writesSincePrune = 0;
  const keys = cache.getAllKeys();
  if (keys.length <= CACHE_CAP) return;
  const aged = keys.map((k) => ({ k, at: readCache(k)?.at ?? 0 })).sort((a, b) => a.at - b.at);
  for (const { k } of aged.slice(0, keys.length - Math.floor(CACHE_CAP * 0.8))) cache.remove(k);
}

function writeCache(key: string, lyrics: Lyrics) {
  if (++writesSincePrune > 50) pruneCache();
  cache.set(key, JSON.stringify({ at: Date.now(), v: CACHE_VERSION, lyrics } satisfies Cached));
}

// --- Sources ---------------------------------------------------------------------------------

async function fromFile(uri: string): Promise<Lyrics | null> {
  const f = new File(uri);
  if (!f.exists) return null;
  const reader = openReader(f);
  try {
    const tags = await readTags(reader);
    return tags.lyrics ? lyricsFromText(tags.lyrics, 'embedded') : null;
  } catch {
    return null;
  } finally {
    reader.close();
  }
}

/** Direct LRCLIB lookup for imported tracks (server tracks go through the server, which caches for everyone). */
async function fromLrclib(t: AppTrack): Promise<Lyrics | null> {
  if (!t.title || t.artist === 'Unknown Artist') return null;
  const get = async (path: string, params: Record<string, string>) => {
    const qs = Object.entries(params)
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
      .join('&');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ONLINE_TIMEOUT_MS);
    try {
      return await fetch(`${LRCLIB}${path}?${qs}`, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    } finally {
      clearTimeout(timer);
    }
  };
  const res = await get('/api/get', lrclibGetParams(t));
  let hit: LrclibHit | null = null;
  if (res.ok) hit = (await res.json()) as LrclibHit;
  else if (res.status !== 404) throw new Error(`lrclib HTTP ${res.status}`);
  if (!hit) {
    const s = await get('/api/search', { artist_name: t.artist, track_name: t.title });
    if (!s.ok) throw new Error(`lrclib HTTP ${s.status}`);
    hit = pickLrclibHit((await s.json()) as LrclibHit[], t.durationMs);
  }
  return lyricsFromLrclibHit(hit);
}

async function loadLyrics(t: AppTrack, base: string, signal: AbortSignal, amll: boolean): Promise<Lyrics> {
  const cached = readCache(t.key);
  // A separate answer keeps a cached LRCLIB hit from hiding a new opt-in, and vice versa.
  const key = amll ? 'amll:' + JSON.stringify([t.key, t.artist, t.title, t.album, t.durationMs]) : '';
  const words = amll ? readCache(key) : null;
  const fromAmll = async () => {
    if (words && Date.now() - words.at < (words.lyrics.source ? 30 * 86_400_000 : 3_600_000)) {
      return hasLyrics(words.lyrics) ? words.lyrics : null;
    }
    const result = await lookupAmll(t, signal);
    if (!signal.aborted) {
      try {
        writeCache(key, result ?? NONE);
      } catch {
        // A full web storage quota must not block this answer or the LRCLIB fallback.
      }
    }
    return result;
  };
  if (t.origin === 'remote') {
    const offline = words?.lyrics.source && !['file', 'embedded'].includes(cached?.lyrics.source ?? '') ? words.lyrics : cached?.lyrics;
    if (!base) return offline ?? NONE;
    try {
      const path = `/api/tracks/${encodeURIComponent(t.id)}/lyrics`;
      const blednify = isBlednifyServer();
      const get = (local: boolean) => apiGet<ServerLyrics & { onlineAllowed?: boolean }>(base, path + (local ? '?local=1' : ''), signal, 15_000);
      const { onlineAllowed, ...answer } = await get(amll && blednify);
      let l = lyricsFromServer(answer);
      // Old servers ignore ?local and already ran their normal lookup. Never infer permission from that.
      if (!hasLyrics(l) && !l.instrumental && settingsStore.getState().lyricsOnline) {
        if (amll && (!blednify || onlineAllowed)) {
          const hit = await fromAmll();
          if (hit) return hit;
          if (blednify) l = lyricsFromServer(await get(false));
        }
        if (!blednify) l = (await fromLrclib(t).catch(() => null)) ?? l;
      }
      writeCache(t.key, l);
      return l;
    } catch (e) {
      if (offline) return offline;
      throw e;
    }
  }
  const outdated = cached?.v !== CACHE_VERSION && cached?.lyrics.source === 'embedded' && !!t.localUri;
  const reusable = !t.network && cached && !outdated && canReuseLocalAnswer(cached, Date.now());
  if (reusable && (!amll || cached.lyrics.source === 'embedded')) return cached.lyrics;
  const lyricFile = t.network?.lyrics;
  let l = lyricFile ? await new File(absUri(lyricFile)).text().then((text) => lyricsFromText(text, 'embedded')).catch(() => null)
    : !reusable && t.localUri ? await fromFile(t.localUri) : null;
  if (!l && outdated) return cached!.lyrics;
  if (!l && amll) {
    const hit = await fromAmll();
    if (hit) return hit;
    if (reusable) return cached.lyrics;
  }
  if (!l && settingsStore.getState().lyricsOnline) l = await fromLrclib(t);
  writeCache(t.key, l ?? NONE);
  return l ?? NONE;
}

function lyricsQuery(track: AppTrack | null, base: string, online: boolean, amll: boolean) {
  return {
    // A rescan of network storage writes the .lrc under a new name: the old path must not answer for the new one.
    queryKey: ['lyrics', track?.key ?? '', track?.origin === 'remote' ? base : '', track?.network?.lyrics ?? '', amll, online] as const,
    queryFn: ({ signal }: { signal: AbortSignal }) => loadLyrics(track!, base, signal, amll),
    // Server lyrics are asked again after a minute (a cheap 304 when unchanged), so a .lrc added on the server
    // shows up the next time the song's lyrics are opened. Imported tracks keep their own rules (`loadLyrics`).
    staleTime: track?.origin === 'remote' ? 60_000 : 60 * 60_000,
    gcTime: 60 * 60_000,
  };
}

/** Lyrics for a track (server lookup for server tracks; embedded tag, then LRCLIB, for imported ones). */
export function useLyrics(track: AppTrack | null): {
  lyrics: Lyrics | null;
  isLoading: boolean;
  isError: boolean;
  refetch(): void;
} {
  const base = useServerBase();
  const online = useStore(settingsStore, (s) => s.lyricsOnline);
  const amll = useStore(settingsStore, (s) => s.lyricsOnline && s.lyricsAmll);
  const q = useQuery({ ...lyricsQuery(track, base, online, amll), enabled: !!track });
  const { refetch, data } = q;
  // The song's timing nudge is applied here, so the player's line, the card and the panels all agree.
  const offset = useLyricsOffset(track?.key);
  const lyrics = useMemo(
    () => (data?.synced && offset ? { ...data, synced: shiftLines(data.synced, offset) } : (data ?? null)),
    [data, offset],
  );
  return { lyrics, isLoading: q.isLoading, isError: q.isError, refetch: () => void refetch() };
}

/** Warm the cache for the song that plays next, so skipping shows its lyrics at once instead of a spinner. */
export function usePrefetchLyrics(track: AppTrack | null | undefined): void {
  const client = useQueryClient();
  const base = useServerBase();
  const online = useStore(settingsStore, (s) => s.lyricsOnline);
  const amll = useStore(settingsStore, (s) => s.lyricsOnline && s.lyricsAmll);
  useEffect(() => {
    if (!track) return;
    // Let the current song's own work settle first.
    const t = setTimeout(() => void client.prefetchQuery(lyricsQuery(track, base, online, amll)), 1_500);
    return () => clearTimeout(t);
  }, [client, track, base, online, amll]);
}

/** Highlight slightly early: progress ticks at ~4 Hz, and a line should light up as it starts, not after. */
const LEAD_MS = 250;

/** Index of the line being sung now. Re-renders only when the line changes, not on every progress tick. */
export function useActiveLyric(lines: readonly LyricLine[]): number {
  return useStore(progressStore, (s) => activeLyricIndex(lines, s.positionMs + LEAD_MS));
}
