import { requireOptionalNativeModule } from 'expo';
import { Directory } from 'expo-file-system';
import { Platform } from 'react-native';

import { importFolderSongs, scanImportFolder } from './folder';
import { receivedPath } from './receive-pure';

export type Connection = { url: string; code: string };
type Subscription = { remove(): void };
type Receiver = {
  requiresPermission(): boolean;
  start(id: string): Promise<Connection | null>;
  stop(id: string): Promise<void>;
  addListener(event: 'batch', listener: (batch: { uri: string }) => void): Subscription;
  addListener(event: 'stopped', listener: (stop: { id: string; reason: string }) => void): Subscription;
};

export const receiver = Platform.OS === 'android' ? requireOptionalNativeModule<Receiver>('WifiReceive') : null;

async function importBatch(uri: string) {
  const directory = new Directory(uri);
  const { signal } = new AbortController();
  try {
    const scan = await scanImportFolder(directory, signal);
    for (const song of scan.songs) song.path = receivedPath(song.path);
    const result = await importFolderSongs(scan.songs, signal, () => {});
    return { imported: result.imported, skipped: scan.skipped + result.skipped };
  } finally {
    try { directory.delete(); } catch { /* Also cleared on next launch. */ }
  }
}

// An in-flight file can finish after the sheet closes. Serialize batches for fingerprint checks.
export function watchReceivedMusic(done: (result: { imported: number; skipped: number } | null) => void) {
  let queue = Promise.resolve();
  const subscription = receiver?.addListener('batch', ({ uri }) => {
    queue = queue.then(() => importBatch(uri)).then(done, () => done(null));
  });
  return () => subscription?.remove();
}
