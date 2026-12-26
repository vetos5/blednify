/** Images of custom album looks, in the app's own files (`looks/`). Stored by name: the container path can change. */
import { File } from 'expo-file-system';
import type { DocumentPickerAsset } from 'expo-document-picker';

import { deleteQuietly, ensureDir, fileAt } from './paths';

const DIR = 'looks';

export async function readHead(asset: DocumentPickerAsset): Promise<Uint8Array> {
  const handle = new File(asset.uri).open();
  try {
    // Awaited here: the read is asynchronous, and the handle must not be closed under it.
    return await handle.readBytes(12);
  } finally {
    handle.close();
  }
}

export async function saveImage(asset: DocumentPickerAsset, name: string): Promise<void> {
  ensureDir(DIR);
  await new File(asset.uri).copy(fileAt(`${DIR}/${name}`));
}

export function removeImage(name: string): void {
  deleteQuietly(`${DIR}/${name}`);
}

/** The URI to show a stored image with; null when it is gone. */
export async function imageUri(name: string): Promise<string | null> {
  const file = fileAt(`${DIR}/${name}`);
  return file.exists ? file.uri : null;
}
