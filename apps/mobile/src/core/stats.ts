import { useQuery } from '@tanstack/react-query';
import {
  AESEncryptionKey,
  AESSealedData,
  aesDecryptAsync,
  aesEncryptAsync,
  CryptoDigestAlgorithm,
  digestStringAsync,
} from 'expo-crypto';
import { useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import { create, useStore } from 'zustand';

import { ApiError } from './api';
import { getDb, writeTx } from './db';
import { fetchLocalTracksByIds } from './library';
import { libraryRequest, librarySyncStore } from './library-sync';
import { queryClient } from './query-client';
import { getServerBase, isBlednifyServer, kv, settingsStore } from './settings';
import {
  dayOf,
  docFor,
  isStatsDoc,
  mergeStats,
  statsUpToDate,
  summarize,
  utf8Decode,
  utf8Encode,
  type DayRange,
  type Partition,
  type StatsDoc,
  type StatTrack,
  type Summary,
} from './stats-doc';
import { resolveTrack, useResolveCtx } from './tracks';
import type { AppTrack } from './types';
import { errorMessage, randomId } from './util';
import { t } from '@/i18n';

export * from './stats-doc';

/**
 * Listening stats ("Wrapped") on the device. The player reports how long each song played (`noteListening`) and when
 * it counts as played (`notePlay`); totals are buffered and added to per-day rows every minute.
 *
 * Backup: the stats document (see stats-doc.ts) is encrypted on the device with AES-256-GCM and stored through the
 * same `/api/library` endpoint as the library backup, under an id derived from the library key. The encryption key
 * is derived from the library key with a different label, and the server only keeps the sha256 of the id it is sent,
 * so a copy of the server's data reads as random bytes. Nothing about listening is ever sent unencrypted.
 */

const K_ENABLED = 'stats.enabled';
const K_DEVICE = 'stats.device';
const K_REV = 'stats.rev';
const K_CLEARED = 'stats.clearedAt';
const K_LAST = 'stats.lastSyncedAt';

/** A song counts as played after 30 s, or half of a shorter song. */
export function playThresholdMs(durationMs: number): number {
  return durationMs > 0 ? Math.min(30_000, Math.max(3_000, durationMs / 2)) : 30_000;
}

type StatsState = {
  enabled: boolean;
  status: 'off' | 'syncing' | 'ok' | 'error';
  error: string | null;
  lastSyncedAt: number | null;
};

export const statsStore = create<StatsState>(() => ({
  enabled: kv.getBoolean(K_ENABLED) ?? true,
  status: 'off',
  error: null,
  lastSyncedAt: kv.getNumber(K_LAST) ?? null,
}));

export function useStatsState(): StatsState {
  return useStore(statsStore, (s) => s);
}

export function setStatsEnabled(enabled: boolean): void {
  kv.set(K_ENABLED, enabled);
  statsStore.setState({ enabled });
  if (!enabled) pending = newPending();
}

function deviceId(): string {
  let id = kv.getString(K_DEVICE);
  if (!id) {
    id = randomId();
    kv.set(K_DEVICE, id);
  }
  return id;
}

const statsKeys = { parts: ['stats', 'parts'] as const };
const changed = () => void queryClient.invalidateQueries({ queryKey: ['stats'] });

// ---------------------------------------------------------------------------------------------
// Recording

type Pending = { tracks: Map<string, StatTrack>; days: Map<string, [number, number]>; hours: Map<string, number> };
const newPending = (): Pending => ({ tracks: new Map(), days: new Map(), hours: new Map() });
let pending = newPending();
let dirty = false;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
const FLUSH_MS = 60_000;
const SEP = '\u0000';

function infoOf(t: AppTrack): StatTrack {
  const i: StatTrack = { t: t.title, a: t.artist, al: t.album, ai: t.albumId, ri: t.artistId, d: Math.round(t.durationMs) };
  if (t.artworkUri) i.art = 1;
  return i;
}

function note(track: AppTrack, plays: number, ms: number) {
  if (!statsStore.getState().enabled || !track.key) return;
  const now = new Date();
  const day = dayOf(now);
  const dk = day + SEP + track.key;
  const cur = pending.days.get(dk);
  if (cur) {
    cur[0] += plays;
    cur[1] += ms;
  } else pending.days.set(dk, [plays, ms]);
  if (ms > 0) {
    const hk = day + SEP + now.getHours();
    pending.hours.set(hk, (pending.hours.get(hk) ?? 0) + ms);
  }
  if (!pending.tracks.has(track.key)) pending.tracks.set(track.key, infoOf(track));
  dirty = true;
  flushTimer ??= setTimeout(() => {
    flushTimer = null;
    void flushStats().catch((e) => console.warn('[stats] flush failed', errorMessage(e)));
  }, FLUSH_MS);
}

/** `ms` of `track` was heard (called by the player as it plays). */
export function noteListening(track: AppTrack, ms: number): void {
  if (ms > 0 && ms < 60_000) note(track, 0, ms);
}

/** `track` played long enough to count as a play (once per time it plays). */
export function notePlay(track: AppTrack): void {
  note(track, 1, 0);
}

/** Adds the buffered totals to the database. */
export async function flushStats(): Promise<void> {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (!dirty) return;
  const batch = pending;
  pending = newPending();
  dirty = false;
  await writeTx(async (db) => {
    for (const [k, [plays, ms]] of batch.days) {
      const [day, key] = k.split(SEP);
      await db.runAsync(
        'INSERT INTO listen_days (day, key, plays, ms) VALUES (?, ?, ?, ?) ON CONFLICT(day, key) DO UPDATE SET plays = plays + excluded.plays, ms = ms + excluded.ms',
        day,
        key,
        plays,
        Math.round(ms),
      );
    }
    for (const [k, ms] of batch.hours) {
      const [day, hour] = k.split(SEP);
      await db.runAsync(
        'INSERT INTO listen_hours (day, hour, ms) VALUES (?, ?, ?) ON CONFLICT(day, hour) DO UPDATE SET ms = ms + excluded.ms',
        day,
        Number(hour),
        Math.round(ms),
      );
    }
    for (const [key, info] of batch.tracks) await db.runAsync('INSERT OR REPLACE INTO listen_tracks (key, info) VALUES (?, ?)', key, JSON.stringify(info));
  });
  kv.set(K_REV, (kv.getNumber(K_REV) ?? 0) + 1);
  changed();
  syncStatsLater();
}

// ---------------------------------------------------------------------------------------------
// Reading

export async function localLikedKeys(): Promise<Set<string>> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ key: string }>('SELECT key FROM likes');
  return new Set(rows.map((row) => row.key));
}

export async function localPlayCounts(): Promise<Map<string, number>> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ key: string; plays: number }>('SELECT key, SUM(plays) AS plays FROM listen_days GROUP BY key');
  const counts = new Map(rows.map(({ key, plays }) => [key, plays]));
  for (const [entry, [plays]] of pending.days) {
    const key = entry.slice(entry.indexOf(SEP) + SEP.length);
    counts.set(key, (counts.get(key) ?? 0) + plays);
  }
  return counts;
}

async function readLocalPartition(): Promise<Partition> {
  const db = await getDb();
  const [days, hours, tracks] = await Promise.all([
    db.getAllAsync<{ day: string; key: string; plays: number; ms: number }>('SELECT day, key, plays, ms FROM listen_days'),
    db.getAllAsync<{ day: string; hour: number; ms: number }>('SELECT day, hour, ms FROM listen_hours'),
    db.getAllAsync<{ key: string; info: string }>('SELECT key, info FROM listen_tracks'),
  ]);
  const p: Partition = { rev: kv.getNumber(K_REV) ?? 0, days: {}, tracks: {} };
  const dayOfRow = (day: string) => (p.days[day] ??= { t: {}, h: {} });
  for (const r of days) dayOfRow(r.day).t[r.key] = [r.plays, r.ms];
  for (const r of hours) dayOfRow(r.day).h[String(r.hour)] = r.ms;
  for (const r of tracks) {
    try {
      p.tracks[r.key] = JSON.parse(r.info) as StatTrack;
    } catch {
      // A damaged row only loses that song's name.
    }
  }
  return p;
}

async function readOthers(): Promise<Record<string, Partition>> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ device: string; data: string }>('SELECT device, data FROM listen_remote');
  const out: Record<string, Partition> = {};
  for (const r of rows) {
    try {
      out[r.device] = JSON.parse(r.data) as Partition;
    } catch {
      // Refetched on the next sync.
    }
  }
  return out;
}

/** Every device's stats: this one's and the ones the backup brought in. */
export async function allPartitions(): Promise<Partition[]> {
  await flushStats();
  const [mine, others] = await Promise.all([readLocalPartition(), readOthers()]);
  return [mine, ...Object.values(others)];
}

/** Every device's stats (this one's and the ones the backup brought in). */
export function useStatsParts(): { parts: Partition[] | undefined; isLoading: boolean } {
  const { data, isLoading } = useQuery({ queryKey: statsKeys.parts, queryFn: allPartitions, staleTime: 30_000 });
  return { parts: data, isLoading };
}

export function useListeningSummary(range: DayRange): { summary: Summary | null; parts: Partition[] | undefined; isLoading: boolean } {
  const { parts, isLoading } = useStatsParts();
  const summary = useMemo(() => (parts ? summarize(parts, range) : null), [parts, range]);
  return { summary, parts, isLoading };
}

/** A playable track for a stats entry: server songs from the stored info, on-device songs from this device's library. */
export function statToTrack(key: string, i: StatTrack): AppTrack {
  const origin = key.startsWith('l:') ? 'local' : 'remote';
  return {
    key,
    id: key.slice(2),
    origin,
    title: i.t,
    artist: i.a,
    album: i.al,
    albumId: i.ai,
    artistId: i.ri,
    durationMs: i.d,
    trackNumber: null,
    discNumber: null,
    year: null,
    genre: null,
    mimeType: '',
    sizeBytes: 0,
    // resolveTrack builds the real artwork URL for server songs that have one.
    artworkUri: origin === 'remote' && i.art ? 'art' : null,
    streamUri: '',
    localUri: null,
    addedAt: '',
  };
}

/**
 * Tracks for stats entries, in order. On-device songs that are no longer on this device (or came from another
 * device) keep their name but can't play (`streamUri` is empty).
 */
export function useStatTracks(entries: readonly { key: string; info: StatTrack }[]): AppTrack[] {
  const ctx = useResolveCtx();
  const localIds = useMemo(() => entries.filter((e) => e.key.startsWith('l:')).map((e) => e.key.slice(2)), [entries]);
  const [locals, setLocals] = useState<ReadonlyMap<string, AppTrack>>(new Map());
  const idsKey = localIds.join(',');
  useEffect(() => {
    let live = true;
    if (!idsKey) return;
    void fetchLocalTracksByIds(idsKey.split(','))
      .then((ts) => {
        if (live) setLocals(new Map(ts.map((t) => [t.key, t])));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [idsKey]);
  return useMemo(
    () => entries.map((e) => locals.get(e.key) ?? resolveTrack(statToTrack(e.key, e.info), ctx)),
    [entries, locals, ctx],
  );
}

// ---------------------------------------------------------------------------------------------
// Encrypted backup

type RemoteCopy = { version: number; data: unknown };
type Sealed = { v: 1; alg: 'A256GCM'; data: string };

const keyCache = new Map<string, Promise<{ id: string; key: AESEncryptionKey }>>();

function keysFor(libraryKey: string): Promise<{ id: string; key: AESEncryptionKey }> {
  let p = keyCache.get(libraryKey);
  if (!p) {
    p = (async () => {
      const id = await digestStringAsync(CryptoDigestAlgorithm.SHA256, `blednify-stats-id:${libraryKey}`);
      const secret = await digestStringAsync(CryptoDigestAlgorithm.SHA256, `blednify-stats-key:${libraryKey}`);
      return { id: `st_${id}`, key: await AESEncryptionKey.import(secret, 'hex') };
    })();
    p.catch(() => keyCache.delete(libraryKey));
    keyCache.set(libraryKey, p);
  }
  return p;
}

async function seal(doc: StatsDoc, key: AESEncryptionKey): Promise<Sealed> {
  const sealed = await aesEncryptAsync(utf8Encode(JSON.stringify(doc)), key);
  return { v: 1, alg: 'A256GCM', data: await sealed.combined('base64') };
}

const UNREADABLE = t('The listening stats backup on the server can’t be read, so it isn’t synced. Stats on this device are safe.');

async function unseal(data: unknown, key: AESEncryptionKey): Promise<StatsDoc> {
  const s = data as Partial<Sealed> | null;
  if (!s || s.v !== 1 || s.alg !== 'A256GCM' || typeof s.data !== 'string') throw new ApiError(UNREADABLE);
  let doc: unknown;
  try {
    const bytes = await aesDecryptAsync(AESSealedData.fromCombined(s.data), key, { output: 'bytes' });
    doc = JSON.parse(utf8Decode(bytes));
  } catch {
    throw new ApiError(UNREADABLE);
  }
  if (!isStatsDoc(doc)) throw new ApiError(UNREADABLE);
  return doc;
}

/** Takes in what the server copy says: other devices' partitions, and a clear made elsewhere. */
async function applyRemote(remote: StatsDoc | null): Promise<{ clearedAt: number; others: Record<string, Partition> }> {
  const me = deviceId();
  const localOthers = await readOthers();
  const clearedAt = kv.getNumber(K_CLEARED) ?? 0;
  const r = mergeStats({ clearedAt, others: localOthers }, remote, me);
  let touched = false;
  await writeTx(async (db) => {
    if (r.wipeLocal) {
      pending = newPending();
      dirty = false;
      await db.execAsync('DELETE FROM listen_days; DELETE FROM listen_hours; DELETE FROM listen_tracks;');
      touched = true;
    }
    for (const id of Object.keys(localOthers)) {
      if (r.others[id]) continue;
      await db.runAsync('DELETE FROM listen_remote WHERE device = ?', id);
      touched = true;
    }
    for (const [id, p] of Object.entries(r.others)) {
      if (localOthers[id]?.rev === p.rev) continue;
      await db.runAsync('INSERT OR REPLACE INTO listen_remote (device, rev, data) VALUES (?, ?, ?)', id, p.rev, JSON.stringify(p));
      touched = true;
    }
  });
  if (r.clearedAt !== clearedAt) kv.set(K_CLEARED, r.clearedAt);
  if (r.wipeLocal) kv.set(K_REV, (kv.getNumber(K_REV) ?? 0) + 1);
  if (touched) changed();
  return { clearedAt: r.clearedAt, others: r.others };
}

async function syncOnce(libraryKey: string): Promise<void> {
  await flushStats();
  const { id, key } = await keysFor(libraryKey);
  let { status, json } = await libraryRequest<RemoteCopy>('GET', id);
  for (let attempt = 0; attempt < 4; attempt++) {
    const remote = status === 404 || !json ? null : json;
    const remoteDoc = remote?.data != null ? await unseal(remote.data, key) : null;
    const { clearedAt, others } = await applyRemote(remoteDoc);
    const next = docFor(clearedAt, others, deviceId(), await readLocalPartition());
    if (statsUpToDate(next, remoteDoc)) return;
    const put = await libraryRequest<RemoteCopy>('PUT', id, { baseVersion: remote?.version ?? 0, data: await seal(next, key) });
    if (put.status !== 409) return;
    ({ status, json } = put);
  }
  throw new ApiError(t('Listening stats keep changing on the server; will retry'));
}

let running: Promise<void> | null = null;
let again = false;

/** Sync the stats backup now (coalesced). */
export function syncStats(): Promise<void> {
  const libraryKey = librarySyncStore.getState().key;
  if (!statsStore.getState().enabled || !libraryKey || !getServerBase() || !isBlednifyServer()) {
    statsStore.setState({ status: 'off' });
    return Promise.resolve();
  }
  if (running) {
    again = true;
    return running;
  }
  statsStore.setState({ status: 'syncing' });
  running = (async () => {
    try {
      do {
        again = false;
        await syncOnce(librarySyncStore.getState().key ?? libraryKey);
      } while (again);
      const now = Date.now();
      kv.set(K_LAST, now);
      statsStore.setState({ status: 'ok', error: null, lastSyncedAt: now });
    } catch (e) {
      statsStore.setState({ status: 'error', error: errorMessage(e) });
    } finally {
      running = null;
    }
  })();
  return running;
}

let syncTimer: ReturnType<typeof setTimeout> | null = null;
/** Pushes new listening at most every 15 minutes while the app is open (and whenever it goes to the background). */
function syncStatsLater(delayMs = 15 * 60_000) {
  syncTimer ??= setTimeout(() => {
    syncTimer = null;
    void syncStats();
  }, delayMs);
}

function syncStatsSoon(delayMs: number) {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = null;
    void syncStats();
  }, delayMs);
}

/** Deletes the listening history here, in the backup, and (on their next sync) on every other device. */
export async function clearListeningStats(): Promise<void> {
  pending = newPending();
  dirty = false;
  await writeTx(async (db) => {
    await db.execAsync('DELETE FROM listen_days; DELETE FROM listen_hours; DELETE FROM listen_tracks; DELETE FROM listen_remote;');
  });
  kv.set(K_CLEARED, Date.now());
  kv.set(K_REV, (kv.getNumber(K_REV) ?? 0) + 1);
  changed();
  await syncStats();
}

let started = false;

/** Syncs at start, when the app goes to the background (after saving what was heard) and comes back, and on key/server change. */
export function startStats(): void {
  if (started) return;
  started = true;
  syncStatsSoon(5_000);
  AppState.addEventListener('change', (s) => {
    if (s === 'active') syncStatsSoon(3_000);
    else void flushStats().then(() => syncStats(), () => undefined);
  });
  librarySyncStore.subscribe((s, prev) => {
    if (s.key !== prev.key) syncStatsSoon(1_000);
  });
  settingsStore.subscribe((s, prev) => {
    if (s.serverUrl !== prev.serverUrl || s.accessToken !== prev.accessToken) syncStatsSoon(2_000);
  });
  statsStore.subscribe((s, prev) => {
    if (s.enabled && !prev.enabled) syncStatsSoon(1_000);
  });
}

