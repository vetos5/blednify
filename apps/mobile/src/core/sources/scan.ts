import { fetch } from 'expo/fetch';

import { getDb, writeTx } from '../db';
import { cancelDownload, removeDownload } from '../downloads';
import { getFolderSidecars } from '../import/folder-pure';
import { parseFileName } from '../import/importer';
import { readTags, utf8 } from '../import/tags';
import { localRowToTrack, removeTrackReferences } from '../library';
import { DIRS, deleteQuietly, fileAt } from '../paths';
import { removeKeysFromQueue, updateQueueTracks } from '../player/engine';
import { invalidate, libKeys, queryClient } from '../query-client';
import { networkPasswords } from './passwords';
import { serializeTrack } from '../tracks';
import { extOf, hashHex, localArtistId, mimeForExt, randomId } from '../util';
import { netFiles } from './native';
import { configure, ensureConfigured, forgetSource, listFiles, setStatus, sourceStore, writeSources } from './runtime';
import { fileStamp, networkFileFromRow, scanDiff, sourceSettings, type NetworkFile, type StorageEntry, type StorageSource } from './storage-pure';

type Existing = { id: string; fingerprint: string; file: string; art: string | null; added_at: string };
type Song = {
  id: string;
  path: string;
  entry: StorageEntry;
  mime: string;
  fingerprint: string;
  cover?: StorageEntry;
  lyrics?: StorageEntry;
};
const scans = new Map<string, AbortController>();
const editing = new Set<string>();
const loadRows = async (id: string) => (await getDb()).getAllAsync<Existing>(
  'SELECT id, fingerprint, file, art, added_at FROM local_tracks WHERE id GLOB ?', `nas-${id}-*`,
);
const join = (parent: string, name: string) => parent ? `${parent}/${name}` : name;

async function read(url: string, offset: number, length: number, signal: AbortSignal) {
  if (!length) return new Uint8Array(0);
  const response = await fetch(url, { headers: { Range: `bytes=${offset}-${offset + length - 1}` }, signal });
  if (response.status !== 206) {
    await response.body?.cancel();
    throw new Error(response.headers.get('x-netfiles-error') ?? 'range');
  }
  return new Uint8Array(await response.arrayBuffer());
}

async function saveBytes(path: string, value: string | Uint8Array) {
  const target = fileAt(path);
  target.create({ intermediates: true, overwrite: true });
  await target.write(value);
}

const progress = (id: string, count: number | undefined) =>
  sourceStore.setState((s) => ({ progress: { ...s.progress, [id]: count } }));
const reason = (error: unknown) => error instanceof Error ? error.message : 'network';

export async function testSource(draft: StorageSource, password: string | undefined) {
  const source = sourceSettings(draft);
  const id = randomId();
  try {
    configure({ ...source, id }, password ?? networkPasswords.get(source.id));
    await listFiles(id, source.folder);
  } finally { forgetSource(id); }
}

export async function saveSource(draft: StorageSource, password: string | undefined) {
  const source = sourceSettings(draft);
  if (editing.has(source.id) || scans.has(source.id)) throw new Error('Wait for the current scan to finish.');
  editing.add(source.id);
  try {
    await testSource(source, password);
    if (password !== undefined) {
      try { await networkPasswords.set(source.id, password); }
      catch { throw new Error('Could not save the password in Android secure storage.'); }
    }
    const previous = sourceStore.getState().sources;
    configure(source, password ?? networkPasswords.get(source.id));
    writeSources(previous.some((s) => s.id === source.id)
      ? previous.map((s) => s.id === source.id ? source : s) : [...previous, source]);
    setStatus(source.id, 'online');
  } finally { editing.delete(source.id); }
  void scanSource(source.id);
}

export function cancelSourceScan(id: string) { scans.get(id)?.abort(); }

async function forgetRows(rows: Existing[]) {
  if (!rows.length) return;
  const keys = rows.map(({ id }) => `l:${id}`);
  await writeTx(async (db) => {
    for (const row of rows) await db.runAsync('DELETE FROM local_tracks WHERE id = ?', row.id);
    await removeTrackReferences(db, keys);
  });
  for (const row of rows) {
    netFiles?.forget(row.id);
    deleteQuietly(row.art);
    deleteQuietly(networkFileFromRow(row.file)?.lyrics ?? null);
  }
  removeKeysFromQueue(new Set(keys));
  await Promise.all(keys.map(async (key) => {
    cancelDownload(key);
    await removeDownload(key);
  }));
}

export async function removeSource(id: string) {
  if (scans.has(id) || editing.has(id)) return;
  editing.add(id);
  try {
    await forgetRows(await loadRows(id));
    await networkPasswords.remove(id);
    forgetSource(id);
    writeSources(sourceStore.getState().sources.filter((s) => s.id !== id));
  } finally {
    editing.delete(id);
    invalidate(libKeys.all);
  }
}

export async function scanSource(id: string) {
  const source = sourceStore.getState().sources.find((s) => s.id === id);
  if (!source || !netFiles || scans.has(id) || editing.has(id)) return;
  const controller = new AbortController();
  const { signal } = controller;
  scans.set(id, controller);
  progress(id, 0);
  let count = 0;
  const found = new Set<string>();
  const changedTracks = new Map<string, ReturnType<typeof localRowToTrack>>();
  try {
    // Reuse the playback connection. The startup probe may not have configured this source yet.
    ensureConfigured(source);
    const previous = new Map((await loadRows(id)).map((row) => [row.id, row]));
    const folders = [source.folder];
    const visited = new Set(folders);
    while (folders.length) {
      if (signal.aborted) return;
      const folder = folders.pop()!;
      const entries = await listFiles(id, folder);
      const sidecars = new Map<string, StorageEntry>();
      for (const entry of entries) {
        const path = join(folder, entry.name);
        if (entry.directory) {
          if (!visited.has(path)) {
            visited.add(path);
            folders.push(path);
          }
        } else sidecars.set(entry.name.toLowerCase(), entry);
      }
      const songs: Song[] = [];
      for (const entry of entries) {
        if (entry.directory || !entry.size) continue;
        const mime = mimeForExt(extOf(entry.name));
        if (!mime.startsWith('audio/')) continue;
        const path = join(folder, entry.name);
        const trackId = `nas-${id}-${hashHex(path)}`;
        const { cover, lyrics } = getFolderSidecars(sidecars, entry.name);
        // Version 2 reads composer credits even from files unchanged since the previous scan.
        const fingerprint = JSON.stringify([2, trackId, source.name, source.address, source.port, source.share, fileStamp(entry), fileStamp(cover), fileStamp(lyrics)]);
        songs.push({ id: trackId, path, entry, mime, fingerprint, cover, lyrics });
        found.add(trackId);
      }
      const old = new Map(songs.flatMap(({ id }) => previous.has(id) ? [[id, previous.get(id)!] as const] : []));
      const changed = new Set(scanDiff(old, songs).changed);
      let folderCover: Uint8Array | undefined;
      for (const song of songs) {
        if (signal.aborted) return;
        if (changed.has(song.id)) {
          const readFile = (file: StorageEntry, path: string, mime: string, offset: number, length: number) => {
            const fileId = `scan-${id}-${hashHex(path)}`;
            const url = netFiles!.url(id, fileId, path, file.size, file.modified, mime);
            return read(url, offset, Math.max(0, Math.min(file.size - offset, length)), signal)
              .finally(() => netFiles!.forget(fileId));
          };
          const tags = await readTags({
            size: song.entry.size,
            read: (offset, length) => readFile(song.entry, song.path, song.mime, offset, length),
            async sidecarLyrics() {
              const lyrics = song.lyrics;
              if (!lyrics || lyrics.size > 256 * 1024) return undefined;
              const bytes = await readFile(lyrics, join(folder, lyrics.name), 'text/plain', 0, lyrics.size);
              return utf8(bytes).replace(/^\uFEFF/, '');
            },
          });
          if (!tags.picture && song.cover && song.cover.size <= 8 * 1024 * 1024) {
            folderCover ??= await readFile(song.cover, join(folder, song.cover.name), 'image/jpeg', 0, song.cover.size);
          }
          const art = tags.picture?.data ?? (song.cover ? folderCover : undefined);
          const suffix = `${song.id}-${hashHex(song.fingerprint)}`;
          const artPath = art?.length ? `${DIRS.art}/${suffix}.${tags.picture?.mime === 'image/png' ? 'png' : 'jpg'}` : null;
          const lyricsPath = tags.lyrics ? `${DIRS.art}/${suffix}.lrc` : null;
          const descriptor: NetworkFile = { source: id, path: song.path, modified: song.entry.modified, ...(lyricsPath ? { lyrics: lyricsPath } : {}) };
          const existing = previous.get(song.id);
          try {
            if (artPath && art) await saveBytes(artPath, art);
            if (lyricsPath && tags.lyrics) await saveBytes(lyricsPath, tags.lyrics);
            if (signal.aborted) throw new Error('cancelled');
            const fallback = parseFileName(song.entry.name);
            const artist = tags.artist ?? tags.albumArtist ?? fallback.artist ?? 'Unknown Artist';
            const album = tags.album ?? 'Unknown Album';
            const albumId = `l:${hashHex(`${(tags.albumArtist ?? artist).toLowerCase()}\0${album.toLowerCase()}`)}`;
            const row = {
              id: song.id, title: tags.title ?? fallback.title, artist, album, album_id: albumId,
              artist_id: localArtistId(artist), duration_ms: tags.durationMs ?? 0,
              track_number: tags.trackNumber ?? null, disc_number: tags.discNumber ?? null, year: tags.year ?? null,
              genre: tags.genre ?? null, composer: tags.composer ?? '', mime_type: song.mime, codec: tags.codec ?? null,
              channels: tags.channels ?? null, immersive: tags.immersive ?? null, size_bytes: song.entry.size,
              file: 'network:' + JSON.stringify(descriptor), art: artPath, added_at: existing?.added_at ?? new Date().toISOString(),
            };
            const updated = localRowToTrack(row);
            await writeTx(async (db) => {
              await db.runAsync(
                `INSERT OR REPLACE INTO local_tracks (id, title, artist, album, album_id, artist_id, duration_ms,
                  track_number, disc_number, year, genre, composer, mime_type, codec, channels, immersive, size_bytes,
                  file, art, fingerprint, added_at, source_path) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
                row.id, row.title, row.artist, row.album, row.album_id, row.artist_id, row.duration_ms,
                row.track_number, row.disc_number, row.year, row.genre, row.composer, row.mime_type, row.codec, row.channels,
                row.immersive, row.size_bytes, row.file, row.art, song.fingerprint, row.added_at, join(source.name, song.path),
              );
              if (existing) {
                const snapshot = serializeTrack(updated);
                for (const table of ['likes', 'recents', 'playlist_tracks']) {
                  await db.runAsync(`UPDATE ${table} SET track = ? WHERE key = ?`, snapshot, updated.key);
                }
              }
            });
            changedTracks.set(updated.key, updated);
          } catch (error) {
            deleteQuietly(artPath);
            deleteQuietly(lyricsPath);
            throw error;
          }
          if (existing) {
            if (existing.art !== artPath) deleteQuietly(existing.art);
            const oldLyrics = networkFileFromRow(existing.file)?.lyrics;
            if (oldLyrics && oldLyrics !== lyricsPath) deleteQuietly(oldLyrics);
          }
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
        if (++count % 20 === 0) {
          progress(id, count);
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      }
    }
    if (signal.aborted) return;
    await forgetRows([...previous.values()].filter((row) => !found.has(row.id)));
    setStatus(id, 'online');
  } catch (error) {
    if (!signal.aborted) setStatus(id, reason(error));
  } finally {
    progress(id, undefined);
    scans.delete(id);
    if (changedTracks.size) updateQueueTracks(changedTracks);
    invalidate(libKeys.all);
    void queryClient.invalidateQueries({ queryKey: ['lyrics'] });
  }
}
