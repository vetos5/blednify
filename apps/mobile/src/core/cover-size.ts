import { isJellyfinCoverUrl } from './jellyfin-pure';
import { isSubsonicCoverUrl } from './subsonic';

/** The server's resize buckets (apps/server/src/artwork.ts). Asking for exactly these lets nearby sizes share a cached image. */
export const ARTWORK_SIZES = [64, 128, 256, 512, 1024] as const;

/**
 * A server cover scaled down for a slot `px` device pixels wide: the smallest bucket that is at least `px`, so a cover is
 * never upscaled (a 48 pt row at 3x is 144 px and gets the 256 bucket; the player's 1000+ px gets the 1024 bucket).
 * Downloaded files, other image endpoints and already sized URLs are unchanged.
 */
export function sizedArtworkUrl(uri: string, px: number): string {
  if (!/^https?:\/\//i.test(uri) && !uri.startsWith('/')) return uri;
  const size = ARTWORK_SIZES.find((s) => s >= px) ?? ARTWORK_SIZES[ARTWORK_SIZES.length - 1];
  if (isSubsonicCoverUrl(uri) && !/[?&]size=/.test(uri)) return `${uri}&size=${size}`;
  // Jellyfin scales (and caches) covers itself; the token is already in the query.
  if (isJellyfinCoverUrl(uri)) return /[?&]maxWidth=/.test(uri) ? uri : `${uri}&maxWidth=${size}`;
  if (!/\/api\/tracks\/[^/?#]+\/artwork$/.test(uri)) return uri;
  return `${uri}?size=${size}`;
}

/**
 * Native image views downsample while decoding, but only after the whole original has been downloaded, and a 48 pt row
 * thumbnail would otherwise hold a multi-megapixel decode. So native asks the Blednify server's resize buckets for covers
 * too, as the web always did. `EXPO_PUBLIC_NATIVE_SIZED_COVERS=0` (set when the bundle is built) turns it off: every
 * native slot then loads the original again.
 */
export const parseSizedCoversFlag = (value: string | undefined): boolean => !['0', 'false', 'off'].includes((value ?? '').trim().toLowerCase());
export const NATIVE_SIZED_COVERS = parseSizedCoversFlag(process.env.EXPO_PUBLIC_NATIVE_SIZED_COVERS);

const BLEDNIFY_COVER = /\/api\/tracks\/[^/?#]+\/artwork$/;

/**
 * The URL of a cover for a slot `width` points wide, on a screen of `ratio` pixels per point. Unchanged when the slot's
 * size is unknown (the original is the safe answer for a full-size cover). On the web every server cover is sized. On native
 * the covers of a Blednify, Jellyfin or Subsonic server (Navidrome, Codetta) are, and only while the flag is on: a Navidrome
 * original can be several megapixels and Codetta's mix covers are 1000 px, for a 48 pt row. Local files and downloaded songs'
 * covers keep their URI. A Subsonic server that ignores `size` just sends the original.
 */
export function coverUriForWidth(
  uri: string,
  width: number | undefined,
  env: { web: boolean; ratio: number; nativeSized?: boolean },
): string {
  if (!width || width <= 0) return uri;
  if (!env.web && !((env.nativeSized ?? NATIVE_SIZED_COVERS) && (BLEDNIFY_COVER.test(uri) || isJellyfinCoverUrl(uri) || isSubsonicCoverUrl(uri)))) return uri;
  return sizedArtworkUrl(uri, Math.ceil(width * env.ratio));
}
