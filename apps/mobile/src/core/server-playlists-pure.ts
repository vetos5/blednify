// The pure part of server playlists (core/server-playlists.ts): mapping the server's answer, which playlist header to
// show while loading, why a playlist can't be shown, and the Library's merged Playlists list. No React, no network, so it
// is unit-tested (test/server-playlists.test.ts).
import { ApiError } from './api-error';
import type { ApiServerPlaylist } from './api';
import type { Playlist, ServerPlaylist } from './types';
import { msg, t } from '@/i18n';

/** A server playlist as the app shows it. `coverUrl` is the server's own cover (Navidrome draws a mosaic), if any. */
export function toServerPlaylist(p: ApiServerPlaylist, coverUrl: string | null): ServerPlaylist {
  return {
    id: p.id,
    name: p.name,
    owner: p.owner,
    comment: p.comment,
    trackCount: p.trackCount,
    durationMs: p.durationMs,
    artworkUris: coverUrl ? [coverUrl] : [],
  };
}

/** The header to show: the loaded playlist, else (until the load fails) the row the user tapped in the list. */
export function playlistHeaderSource<T>(loaded: T | undefined, failed: boolean, tapped: T | undefined): T | undefined {
  return loaded ?? (failed ? undefined : tapped);
}

/**
 * Why a playlist can't be shown, once it has failed and nothing was loaded before: `refused` for a rejected token,
 * `offline` for anything else. A 404 is "gone", not an outage (false).
 */
export function playlistUnreachable(failed: boolean, loaded: boolean, error: unknown): false | 'offline' | 'refused' {
  if (!failed || loaded || (error instanceof ApiError && error.status === 404)) return false;
  return error instanceof ApiError && (error.status === 401 || error.status === 403) ? 'refused' : 'offline';
}

/** Rows of the Library's Playlists list: the phone's playlists in their order, then the server's under a heading. */
export type PlaylistItem =
  | { type: 'local'; playlist: Playlist }
  | { type: 'heading'; title: string }
  | { type: 'server'; playlist: ServerPlaylist };

export const SERVER_PLAYLISTS_HEADING = msg('On your server');

export function playlistRows(local: readonly Playlist[], server: readonly ServerPlaylist[]): PlaylistItem[] {
  const out: PlaylistItem[] = local.map((p) => ({ type: 'local', playlist: p }));
  if (server.length) {
    out.push({ type: 'heading', title: t(SERVER_PLAYLISTS_HEADING) });
    for (const p of server) out.push({ type: 'server', playlist: p });
  }
  return out;
}
