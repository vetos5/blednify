/**
 * Which expo-image cache a cover goes through. Everything is 'memory-disk' (decoded in Glide's in-memory cache, original on
 * disk), which is what makes a scrolled list and a returning screen show covers at once. expo-image has no setting for the
 * memory cache's size (Android's Glide sizes it itself, about two screens of pixels, and trims it on low memory), so the
 * one thing that can be varied from JS is which images enter it.
 *
 * `EXPO_PUBLIC_ROW_THUMB_CACHE=disk` (set when the bundle is built, so a test build can differ from a release) keeps small
 * list-row covers out of the memory cache, to find out on a device whether they matter for the memory growth seen in a
 * long soak (docs/PERFORMANCE.md). Unset it is the same 'memory-disk' as before. The cost of 'disk': a recycled row loads its
 * cover asynchronously and fades it in again instead of showing it at once.
 */
export type CoverCachePolicy = 'memory-disk' | 'disk';

/** Covers up to this many points wide are list-row thumbnails; larger ones (cards, the player's artwork) always stay in memory. */
export const ROW_THUMB_MAX_SIZE = 64;

export const ROW_THUMB_POLICY: CoverCachePolicy = process.env.EXPO_PUBLIC_ROW_THUMB_CACHE === 'disk' ? 'disk' : 'memory-disk';

export function coverCachePolicy(size: number | undefined, rowThumbs: CoverCachePolicy = ROW_THUMB_POLICY): CoverCachePolicy {
  return size !== undefined && size <= ROW_THUMB_MAX_SIZE ? rowThumbs : 'memory-disk';
}
