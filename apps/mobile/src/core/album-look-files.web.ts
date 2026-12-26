/** Images of custom album looks in the web app: blobs in IndexedDB, shown through object URLs. */
import type { DocumentPickerAsset } from 'expo-document-picker';

const DB = 'blednify-looks';
const STORE = 'images';
const urls = new Map<string, string>();

function run<T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(STORE, mode);
      const req = op(tx.objectStore(STORE));
      tx.oncomplete = () => {
        db.close();
        resolve(req.result);
      };
      tx.onerror = tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}

const blobOf = async (asset: DocumentPickerAsset): Promise<Blob> => asset.file ?? (await fetch(asset.uri)).blob();

export async function readHead(asset: DocumentPickerAsset): Promise<Uint8Array> {
  return new Uint8Array(await (await blobOf(asset)).slice(0, 12).arrayBuffer());
}

export async function saveImage(asset: DocumentPickerAsset, name: string): Promise<void> {
  const blob = await blobOf(asset);
  await run('readwrite', (s) => s.put(blob, name));
}

export function removeImage(name: string): void {
  const url = urls.get(name);
  if (url) URL.revokeObjectURL(url);
  urls.delete(name);
  void run('readwrite', (s) => s.delete(name)).catch(() => {});
}

export async function imageUri(name: string): Promise<string | null> {
  const known = urls.get(name);
  if (known) return known;
  const blob = await run<Blob | undefined>('readonly', (s) => s.get(name)).catch(() => undefined);
  if (!blob) return null;
  const url = urls.get(name) ?? URL.createObjectURL(blob);
  urls.set(name, url);
  return url;
}
