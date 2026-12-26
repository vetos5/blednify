import { Directory, File } from 'expo-file-system';
import { Platform } from 'react-native';

import { getDb } from '../db';
import { invalidate, libKeys } from '../query-client';
import { kv } from '../settings';
import { extOf, mimeForExt } from '../util';
import { folderRootName, getFolderSidecars, isPlaylistFile } from './folder-pure';
import { fingerprintFile, importOne, type ImportSidecars } from './importer';

const FOLDER_KEY = 'library.importFolder';
const AUTO_KEY = 'library.checkFolderAtStart';
export const folderImportSupported = Platform.OS === 'android';
export const rememberedFolder = () => kv.getString(FOLDER_KEY);
export const autoCheckFolderEnabled = () => kv.getBoolean(AUTO_KEY) ?? false;

export function setAutoCheckFolder(enabled: boolean) {
  kv.set(AUTO_KEY, enabled);
}

export type FolderSong = ImportSidecars & { file: File; name: string; path: string; size: number };

export async function pickImportFolder(): Promise<Directory> {
  return Directory.pickDirectoryAsync(rememberedFolder());
}

export function rememberFolder(directory: Directory) {
  kv.set(FOLDER_KEY, directory.uri);
}

const yieldToUI = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export async function scanImportFolder(directory: Directory, signal: AbortSignal): Promise<{
  songs: FolderSong[]; bytes: number; skipped: number;
}> {
  const db = await getDb();
  const existing = await db.getAllAsync<{ fingerprint: string }>('SELECT fingerprint FROM local_tracks');
  const known = new Set(existing.map((row) => row.fingerprint));
  const stack = [{ directory, path: folderRootName(directory.name) }];
  const visited = new Set<string>();
  const songs: FolderSong[] = [];
  let bytes = 0;
  let skipped = 0;
  while (stack.length && !signal.aborted) {
    const current = stack.pop()!;
    if (visited.has(current.directory.uri)) continue;
    visited.add(current.directory.uri);
    await yieldToUI();
    let entries: (Directory | File)[];
    try {
      entries = current.directory.list();
    } catch (error) {
      if (current.directory === directory) throw error;
      skipped++;
      continue;
    }
    const files = new Map(entries.flatMap((entry) => entry instanceof File ? [[entry.name.toLowerCase(), entry] as const] : []));
    for (const entry of entries) {
      if (signal.aborted) break;
      if (entry instanceof Directory) {
        stack.push({ directory: entry, path: `${current.path}/${entry.name}` });
        continue;
      }
      const name = entry.name;
      const mime = mimeForExt(extOf(name));
      if (isPlaylistFile(name, entry.type)) continue;
      if (!mime.startsWith('audio/') && !entry.type?.startsWith('audio/')) continue;
      try {
        const fingerprint = await fingerprintFile(entry);
        if (known.has(fingerprint)) {
          skipped++;
          continue;
        }
        known.add(fingerprint);
        const { cover, lyrics } = getFolderSidecars(files, name);
        const size = entry.size;
        bytes += size + (cover?.size ?? 0) + (lyrics?.size ?? 0);
        songs.push({ file: entry, name, path: `${current.path}/${name}`, cover, lyrics, size });
      } catch {
        skipped++;
      }
    }
  }
  return { songs, bytes, skipped };
}

export async function importFolderSongs(songs: FolderSong[], signal: AbortSignal, progress: (done: number) => void) {
  let imported = 0;
  let skipped = 0;
  try {
    for (const song of songs) {
      if (signal.aborted) break;
      try {
        if (await importOne({ uri: song.file.uri, name: song.name, size: song.size, mimeType: song.file.type }, song)) imported++;
        else skipped++;
      } catch {
        skipped++;
      }
      progress(imported + skipped);
      if ((imported + skipped) % 10 === 0) invalidate(libKeys.all);
      await yieldToUI();
    }
  } finally {
    invalidate(libKeys.all);
  }
  return { imported, skipped };
}
