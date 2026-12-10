/**
 * Playlists kept on a Subsonic server (Navidrome…), shown next to the phone's own playlists.
 *
 * They are read-only in the app: the phone's playlists are the ones you edit (and that the library backup carries).
 * "Save a copy" turns one into a phone playlist. The data comes through `apiGet` like every other server list
 * (subsonic.ts answers /api/server-playlists), so a Blednify server simply never shows any.
 */
import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { useStore } from 'zustand';

import { ApiError, apiGet, trackArtworkUrl, type ApiServerPlaylist, type ApiServerPlaylistDetail } from './api';
import { addToPlaylist, createPlaylist } from './library';
import { queryClient } from './query-client';
import { getServerBase, getSubsonic, settingsStore, useServerBase } from './settings';
import { EMPTY_TRACKS, fromApiTrack, useResolvedTracks } from './tracks';
import type { AppTrack, ServerPlaylist } from './types';

const STALE_MS = 5 * 60_000;
const EMPTY: ServerPlaylist[] = [];

export const serverPlaylistKeys = {
  all: ['server-playlists'] as const,
  list: (base: string, user: string) => ['server-playlists', base, user, 'list'] as const,
  detail: (base: string, user: string, id: string) => ['server-playlists', base, user, id] as const,
};

/** The logged-in Subsonic user, or '' on a Blednify server (which has no server playlists). */
const useSubsonicUser = () => useStore(settingsStore, (s) => (s.serverKind === 'subsonic' ? (s.subsonic?.user ?? '') : ''));

export function fromApiServerPlaylist(p: ApiServerPlaylist, base: string): ServerPlaylist {
  return {
    id: p.id,
    name: p.name,
    owner: p.owner,
    comment: p.comment,
    trackCount: p.trackCount,
    durationMs: p.durationMs,
    artworkUris: p.artworkTrackId && base ? [trackArtworkUrl(base, p.artworkTrackId)] : [],
  };
}

export const fetchServerPlaylists = (base: string, signal?: AbortSignal, timeoutMs?: number) =>
  apiGet<{ items: ApiServerPlaylist[] }>(base, '/api/server-playlists', signal, timeoutMs).then((r) => r.items);

export const fetchServerPlaylist = (base: string, id: string, signal?: AbortSignal, timeoutMs?: number) =>
  apiGet<ApiServerPlaylistDetail>(base, `/api/server-playlists/${encodeURIComponent(id)}`, signal, timeoutMs);

/**
 * The server's playlists, or none: on a Blednify server, and while the server can't be reached (the group just
 * isn't shown then; the phone's own playlists and downloads are all that work offline anyway).
 */
export function useServerPlaylists(): ServerPlaylist[] {
  const base = useServerBase();
  const user = useSubsonicUser();
  const q = useQuery({
    queryKey: serverPlaylistKeys.list(base, user),
    queryFn: ({ signal }) => fetchServerPlaylists(base, signal),
    enabled: !!base && !!user,
    staleTime: STALE_MS,
  });
  const { data, isError } = q;
  return useMemo(() => (data && !isError ? data.map((p) => fromApiServerPlaylist(p, base)) : EMPTY), [data, isError, base]);
}

export type ServerPlaylistState = {
  playlist: ServerPlaylist | null;
  tracks: AppTrack[];
  isLoading: boolean;
  /** Why it couldn't be loaded, when it isn't simply gone (see catalog's `Unreachable`). */
  unreachable: false | 'offline' | 'refused';
  retry: () => void;
};

/** One server playlist with its songs. While loading, the header comes from the list the user tapped. */
export function useServerPlaylist(id: string): ServerPlaylistState {
  const base = useServerBase();
  const user = useSubsonicUser();
  const q = useQuery({
    queryKey: serverPlaylistKeys.detail(base, user, id),
    queryFn: ({ signal }) => fetchServerPlaylist(base, id, signal),
    enabled: !!base && !!user && !!id,
    staleTime: STALE_MS,
  });
  const seed = useMemo(
    () => queryClient.getQueryData<ApiServerPlaylist[]>(serverPlaylistKeys.list(base, user))?.find((p) => p.id === id),
    [base, user, id],
  );
  const apiTracks = useMemo(() => q.data?.tracks.map((t) => fromApiTrack(t, base)), [q.data, base]);
  const tracks = useResolvedTracks(apiTracks ?? EMPTY_TRACKS);
  const source = q.data ?? (q.isError ? undefined : seed);
  const playlist = useMemo(() => (source ? fromApiServerPlaylist(source, base) : null), [source, base]);
  const { refetch } = q;
  const retry = useCallback(() => void refetch(), [refetch]);
  let unreachable: ServerPlaylistState['unreachable'] = false;
  if (q.isError && !q.data && !(q.error instanceof ApiError && q.error.status === 404)) {
    unreachable = q.error instanceof ApiError && (q.error.status === 401 || q.error.status === 403) ? 'refused' : 'offline';
  }
  return { playlist, tracks, isLoading: !!user && q.isLoading, unreachable, retry };
}

/** Copies a server playlist into a new phone playlist (same name, same songs in order) and returns its id. */
export async function saveServerPlaylistCopy(id: string): Promise<string> {
  const base = getServerBase();
  const user = getSubsonic()?.user ?? '';
  const detail = await queryClient.fetchQuery({
    queryKey: serverPlaylistKeys.detail(base, user, id),
    queryFn: ({ signal }) => fetchServerPlaylist(base, id, signal),
    staleTime: 60_000,
  });
  const copy = await createPlaylist(detail.name);
  await addToPlaylist(
    copy,
    detail.tracks.map((t) => fromApiTrack(t, base)),
  );
  return copy;
}

/** Ask the server again (the list after it came back, or a pull to refresh). */
export function refreshServerPlaylists(): void {
  void queryClient.invalidateQueries({ queryKey: serverPlaylistKeys.all });
}
