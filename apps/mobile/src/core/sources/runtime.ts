import { AppState } from 'react-native';
import { create, useStore } from 'zustand';

import { netFiles } from './native';
import { networkPasswords } from './passwords';
import { kv } from '../settings';
import type { AppTrack } from '../types';
import { parseDavList, type StorageEntry, type StorageSource } from './storage-pure';

export const networkStorageSupported = !!netFiles;
const CONFIG = 'network.sources';
const loaded = new Set<string>();
const unavailable = new Map<string, number>();

function readSources(): StorageSource[] {
  try { return netFiles ? JSON.parse(kv.getString(CONFIG) ?? '[]') as StorageSource[] : []; }
  catch { return []; }
}

export const sourceStore = create<{
  sources: StorageSource[];
  status: Record<string, string>;
  progress: Record<string, number | undefined>;
}>(() => ({ sources: readSources(), status: {}, progress: {} }));

export const useNetworkSources = () => useStore(sourceStore);
export function writeSources(sources: StorageSource[]) {
  kv.set(CONFIG, JSON.stringify(sources));
  sourceStore.setState({ sources });
}

export function setStatus(id: string, status: string) {
  if (status === 'online') unavailable.delete(id);
  else if (!unavailable.has(id)) unavailable.set(id, Date.now());
  if (sourceStore.getState().status[id] !== status) sourceStore.setState((s) => ({ status: { ...s.status, [id]: status } }));
}

export function configure(source: StorageSource, password: string) {
  netFiles?.configure(source.id, source.protocol, source.address, source.port, source.share, source.user, password, source.allowHttp);
  loaded.add(source.id);
}

export function ensureConfigured(source: StorageSource) {
  if (!loaded.has(source.id)) configure(source, networkPasswords.get(source.id));
}

export function forgetSource(id: string) {
  loaded.delete(id);
  unavailable.delete(id);
  netFiles?.remove(id);
}

export const useNetworkUnavailable = (source: string | undefined) => useStore(sourceStore,
  (s) => !!source && !!s.status[source] && s.status[source] !== 'online');

export function networkUnavailable(source: string) {
  const offlineAt = unavailable.get(source);
  return offlineAt !== undefined && Date.now() - offlineAt < 20_000;
}

export function networkStreamUrl(track: AppTrack, skipUnavailable = true): string {
  const file = track.network;
  if (!file || !netFiles) return '';
  if (skipUnavailable && networkUnavailable(file.source)) return '';
  if (!loaded.has(file.source)) {
    const source = sourceStore.getState().sources.find(({ id }) => id === file.source);
    if (!source) return '';
    try { configure(source, networkPasswords.get(source.id)); }
    catch { setStatus(source.id, 'credentials'); return ''; }
  }
  return netFiles.url(file.source, track.id, file.path, track.sizeBytes, file.modified, track.mimeType);
}

export async function listFiles(id: string, path: string): Promise<StorageEntry[]> {
  const result = await netFiles?.list(id, path);
  if (result?.entries) return result.entries;
  if (result?.xml && result.url) return parseDavList(result.xml, result.url);
  throw new Error(result?.error ?? 'network');
}

netFiles?.addListener('reachability', ({ id, online }) => {
  if (sourceStore.getState().sources.some((source) => source.id === id)) setStatus(id, online ? 'online' : 'network');
});

const checking = new Set<string>();
async function checkSavedSources() {
  for (const source of sourceStore.getState().sources) {
    if (checking.has(source.id) || sourceStore.getState().progress[source.id] !== undefined) continue;
    checking.add(source.id);
    try {
      ensureConfigured(source);
      await listFiles(source.id, source.folder);
      if (sourceStore.getState().sources.includes(source)) setStatus(source.id, 'online');
    } catch (error) {
      if (sourceStore.getState().sources.includes(source)) setStatus(source.id, error instanceof Error ? error.message : 'network');
    } finally { checking.delete(source.id); }
  }
}

export function startNetworkSources() {
  if (!netFiles) return;
  void checkSavedSources();
  AppState.addEventListener('change', (state) => { if (state === 'active') void checkSavedSources(); });
  setInterval(() => { if (AppState.currentState === 'active') void checkSavedSources(); }, 60_000);
}
