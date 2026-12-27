import { Platform } from 'react-native';
import { createMMKV } from 'react-native-mmkv';

import { fromTtml, matchFile, MAX_TTML, parseIndex, type Index, type Song } from './amll-pure';
import type { Lyrics } from './lyrics-pure';
import { settingsStore } from './settings';

const ROOT = 'https://raw.githubusercontent.com/amll-dev/amll-ttml-db/main/';
const DAY = 86_400_000;
// Web storage shares a small quota with the queue. Keep its index in memory and use the HTTP cache.
const storage = Platform.OS === 'web' ? null : createMMKV({ id: 'blednify-amll' });
const enabled = () => settingsStore.getState().lyricsOnline && settingsStore.getState().lyricsAmll;

async function download(path: string, limit: number): Promise<string> {
  if (!enabled()) throw new Error('Disabled');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(ROOT + path, {
      signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
    });
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit) throw new Error('Unavailable');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let size = 0;
    let text = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      size += value.byteLength;
      if (size > limit) throw new Error('Too large');
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

let index: Index | undefined;
let refreshAt = 0;
let pending: Promise<Index> | undefined;

async function loadIndex(): Promise<Index> {
  if (!index) {
    const saved = storage?.getString('index');
    if (saved) {
      index = parseIndex(saved);
      refreshAt = (storage?.getNumber('at') ?? 0) + DAY;
    }
  }
  if (index && refreshAt > Date.now()) return index;
  refreshAt = Date.now() + 15 * 60_000;
  try {
    const raw = await download('metadata/raw-lyrics-index.jsonl', 5 * 1024 * 1024);
    const next = parseIndex(raw);
    if (!next.size) throw new Error('Empty index');
    index = next;
    refreshAt = Date.now() + DAY;
    storage?.set('index', raw);
    storage?.set('at', Date.now());
  } catch {
    // Keep the last good index in memory even when offline or out of storage.
    index ??= new Map();
  }
  return index;
}

export async function lookupAmll(song: Song, signal: AbortSignal): Promise<Lyrics | null> {
  if (!enabled() || signal.aborted) return null;
  try {
    pending ??= loadIndex().finally(() => { pending = undefined; });
    const file = matchFile(await pending, song);
    if (!file || signal.aborted || !enabled()) return null;
    const xml = await download('raw-lyrics/' + file, MAX_TTML);
    return enabled() && !signal.aborted ? fromTtml(xml, song.durationMs) : null;
  } catch {
    return null;
  }
}
