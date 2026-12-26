import { canonicalServerUrl, serverFetch } from './server-route';
/**
 * A tiny RGBA thumbnail of a cover, for its colors. Native: the bytes are decoded and scaled by Skia (expo-image's
 * blurhash / thumbhash would blur small accents away, and can't send our auth header from a URL).
 */
import { File } from 'expo-file-system';

import { authHeadersFor } from './auth';
import { sizedArtworkUrl } from './cover-size';

export type Sample = { data: ArrayLike<number>; width: number; height: number };

const SIDE = 40;
/** A cover file bigger than this is not decoded just for its colors. */
const MAX_BYTES = 12_000_000;

async function bytesOf(uri: string): Promise<Uint8Array> {
  if (uri.startsWith('file:')) {
    const file = new File(uri);
    if (file.size > MAX_BYTES) throw new Error('cover too large');
    return file.bytes();
  }
  const url = canonicalServerUrl(sizedArtworkUrl(uri, 64));
  const res = await serverFetch(url, { headers: authHeadersFor(url) });
  if (!res.ok) throw new Error(`cover ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > MAX_BYTES) throw new Error('cover too large');
  return bytes;
}

export async function sampleCover(uri: string): Promise<Sample> {
  const bytes = await bytesOf(uri);
  // Loaded on first use: Skia is only otherwise needed by Wrapped.
  const { Skia, AlphaType, ColorType } = await import('@shopify/react-native-skia');
  const image = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(bytes));
  const surface = Skia.Surface.Make(SIDE, SIDE);
  if (!image || !surface) throw new Error('cover not decoded');
  surface
    .getCanvas()
    .drawImageRect(image, Skia.XYWHRect(0, 0, image.width(), image.height()), Skia.XYWHRect(0, 0, SIDE, SIDE), Skia.Paint());
  surface.flush();
  const shot = surface.makeImageSnapshot();
  const data = shot.readPixels(0, 0, { width: SIDE, height: SIDE, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul });
  shot.dispose();
  image.dispose();
  surface.dispose();
  if (!data) throw new Error('cover not read');
  return { data, width: SIDE, height: SIDE };
}
