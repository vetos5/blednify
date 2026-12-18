import { isJellyfinId } from './jellyfin-pure';
import type { ServerKind } from './settings';
import { isSubsonicId } from './subsonic';

/**
 * Ids are shaped by the server that made them: Blednify's are 16 hex digits, Jellyfin's 32 hex, Navidrome's 22 letters and
 * digits (covers `al-…`, `mf-…`, `ar-…`), Codetta's a letter and a dash before the file's or album's name in base64url
 * (`s-…` songs, `a-…` albums, `r-…` artists) and `mix-…` for its mixes. After a switch the app still holds songs, albums, artists and mixes of the server
 * it had before (recents, likes, playlists, search history, the queue); a cover asked of the new server for such an id can
 * only 404, so these say whether `id` can be one of `kind`'s.
 */
const NAVIDROME_SHAPED = /^[A-Za-z0-9]{22}$|^(al|mf|ar|pl|sh|rd)-|^[sar]-[\w-]+$|^mix-/;

export const isBlednifyId = (id: string): boolean => !isJellyfinId(id) && !NAVIDROME_SHAPED.test(id);

export function coverIdFits(kind: ServerKind, id: string): boolean {
  return kind === 'jellyfin' ? isJellyfinId(id) : kind === 'subsonic' ? isSubsonicId(id) : isBlednifyId(id);
}

/**
 * Whether a saved row (a song in recents, likes or a playlist) belongs on the saved server's screens: a song on the phone
 * always does (a file, or a finished download that plays offline), a server song only when its id is one that server could
 * have made. The others are the old server's after a switch: hidden when read, never deleted, so switching back shows them again.
 */
export const rowFitsServer = (kind: ServerKind, t: { origin: string; id: string }, offline: boolean): boolean =>
  t.origin === 'local' || offline || coverIdFits(kind, t.id);

/**
 * Whether the album of a recently played song can be a tile on the saved server's screens (the car's "Jump back in"): an
 * album of the phone's own files always can; a server album only when its id is one that server could have made. A song
 * of the old server that stayed because it is downloaded (`rowFitsServer`) plays offline, but its album can't be opened on
 * the new server: the tile would answer "Not found" or an empty folder, so it is left out.
 */
export const albumFitsServer = (kind: ServerKind, t: { origin: string; albumId: string }): boolean =>
  t.origin === 'local' || coverIdFits(kind, t.albumId);
