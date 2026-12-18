import { md5 } from './md5';

/**
 * The file name (without its extension) a downloaded song and its cover are kept under: the song's id when that is a plain,
 * short name (every id Blednify, Navidrome and Jellyfin make, so names already on a phone stay as they are), else a hash of
 * it. Codetta's ids are the song's file path in base64url (`s-…`), which runs past the 255 bytes a file name may have for a
 * long path in a non-Latin script (and `.part` and the extension come on top).
 */
export function downloadStem(id: string): string {
  return /^[A-Za-z0-9_-]{1,96}$/.test(id) ? id : `x-${md5(id)}`;
}
