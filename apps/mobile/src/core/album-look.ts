/** Custom album looks: kept on this device, one per album, removable (album-look-pure.ts holds the shape). */
import { getDocumentAsync } from 'expo-document-picker';
import { randomUUID } from 'expo-crypto';
import { useEffect, useState } from 'react';
import { create, useStore } from 'zustand';

import { imageUri, readHead, removeImage, saveImage } from './album-look-files';
import { changeLook, imageTypeOf, parseAlbumLooks, type AlbumLook, type AlbumLooks } from './album-look-pure';
import { kv } from './settings';

export { albumLookKey, TITLE_FONTS, type AlbumLook, type TitleFont } from './album-look-pure';

const KEY = 'album.looks.v1';
const MAX_IMAGE_BYTES = 15_000_000;

const store = create<{ looks: AlbumLooks }>(() => ({ looks: parseAlbumLooks(kv.getString(KEY)) }));

/** Changes one album's look (`null` removes it) and deletes the images nothing names any more. */
export function setAlbumLook(key: string, patch: AlbumLook | null): void {
  const { looks, dropped } = changeLook(store.getState().looks, key, patch);
  kv.set(KEY, JSON.stringify(looks));
  store.setState({ looks });
  dropped.forEach(removeImage);
}

export function useAlbumLook(key: string | null): AlbumLook | null {
  return useStore(store, (s) => (key ? (s.looks.find(([k]) => k === key)?.[1] ?? null) : null));
}

/** The URI of a look's image; null while it loads, or when there is none. */
export function useLookImage(name: string | undefined): string | null {
  const [found, setFound] = useState<{ name: string; uri: string | null }>();
  useEffect(() => {
    if (!name) return;
    let live = true;
    void imageUri(name)
      .catch(() => null)
      .then((uri) => {
        if (live) setFound({ name, uri });
      });
    return () => {
      live = false;
    };
  }, [name]);
  return name && found?.name === name ? found.uri : null;
}

export type PickResult = 'saved' | 'cancelled' | 'not-an-image' | 'too-large';

/** Lets the user choose an image for an album's poster or logo (a logo has to be a PNG, for its transparency). */
export async function pickAlbumImage(key: string, field: 'poster' | 'logo'): Promise<PickResult> {
  const picked = await getDocumentAsync({ type: field === 'logo' ? 'image/png' : 'image/*', copyToCacheDirectory: true });
  const asset = picked.canceled ? null : picked.assets[0];
  if (!asset) return 'cancelled';
  if ((asset.size ?? 0) > MAX_IMAGE_BYTES) return 'too-large';
  const type = imageTypeOf(await readHead(asset));
  if (!type || (field === 'logo' && type !== 'png')) return 'not-an-image';
  const name = `${randomUUID().replace(/-/g, '').slice(0, 20)}.${type}`;
  await saveImage(asset, name);
  setAlbumLook(key, { [field]: name });
  return 'saved';
}
