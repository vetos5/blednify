import { isJellyfinId } from './jellyfin-pure';
import type { ServerKind } from './settings';
import { isSubsonicId } from './subsonic';

/**
 * Ids are shaped by the server that made them: Blednify's are 16 hex digits, Jellyfin's 32 hex, Navidrome's 22 letters and
 * digits (covers `al-…`, `mf-…`, `ar-…`). After a switch the app still holds songs, albums, artists and mixes of the server
 * it had before (recents, likes, playlists, search history, the queue); a cover asked of the new server for such an id can
 * only 404, so these say whether `id` can be one of `kind`'s.
 */
const NAVIDROME_SHAPED = /^[A-Za-z0-9]{22}$|^(al|mf|ar|pl|sh|rd)-/;

export const isBlednifyId = (id: string): boolean => !isJellyfinId(id) && !NAVIDROME_SHAPED.test(id);

export function coverIdFits(kind: ServerKind, id: string): boolean {
  return kind === 'jellyfin' ? isJellyfinId(id) : kind === 'subsonic' ? isSubsonicId(id) : isBlednifyId(id);
}
