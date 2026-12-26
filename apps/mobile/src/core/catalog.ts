import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getRandomBytes } from 'expo-crypto';
import { addNetworkStateListener, type NetworkState } from 'expo-network';
import { useStore } from 'zustand';

import {
  ApiError,
  apiGet,
  queryString,
  toApiError,
  serverUrlProblem,
  type ApiAlbum,
  type ApiArtist,
  type ApiHealth,
  type ApiPage,
  type ApiSearch,
  type ApiTrack,
} from './api';
import { dedupeById, failedToReach, fetchAllPages, listUnreachable, nextOffset, searchPlaceholder, serverIdentity, type Unreachable } from './catalog-pure';
import { fetchLocalAlbumTracks, fetchLocalArtistTracks, searchLocal } from './library';
import { libKeys, queryClient } from './query-client';
import { getJellyfinDeviceId, normalizeServerUrl, settingsStore, useServerBase, type JellyfinAuth, type ServerKind, type SubsonicAuth } from './settings';
import { probeJellyfin } from './jellyfin';
import { probeSubsonic, subsonicAuthWithSalt } from './subsonic';
import {
  albumsFromTracks,
  artistsFromTracks,
  dedupeByKey,
  EMPTY_TRACKS,
  fromApiAlbum,
  fromApiArtist,
  fromApiTrack,
  resolveTrack,
  useResolveCtx,
  useResolvedTracks,
} from './tracks';
import type { AlbumView, AppTrack, ArtistView, Origin } from './types';
import { errorMessage } from './util';
import { t } from '@/i18n';

export type { Unreachable } from './catalog-pure';

const PAGE_SIZE = 100;
const CATALOG_STALE_MS = 5 * 60_000;

// ---------------------------------------------------------------------------------------------
// Server status

/**
 * The health answer is cached for up to a minute, and `online` wins over the phone's own offline flag (a LAN
 * server can answer with the radio off). Without this, turning Wi-Fi and data off left Home saying
 * "Server · 220 songs" for up to a minute. Any change in the phone's connection asks the server again now.
 */
let netWatch: { remove(): void } | null = null;
let lastNet: string | null = null;
function watchNetworkForHealth() {
  netWatch ??= addNetworkStateListener((net: NetworkState) => {
    const key = `${net.isConnected}:${net.isInternetReachable}:${net.type}`;
    if (key === lastNet) return;
    lastNet = key;
    void queryClient.invalidateQueries({ queryKey: ['health'] });
  });
}

export function useServerStatus(): {
  online: boolean;
  needsToken: boolean;
  trackCount: number;
  isLoading: boolean;
  serverUrl: string;
} {
  const base = useServerBase();
  const token = useStore(settingsStore, (s) =>
    s.serverKind === 'subsonic' ? `subsonic:${s.subsonic?.user}:${s.subsonic?.t}` : s.serverKind === 'jellyfin' ? `jellyfin:${s.jellyfin?.userId}:${s.jellyfin?.token}` : s.accessToken,
  );
  useEffect(watchNetworkForHealth, []);
  const q = useQuery({
    queryKey: ['health', base, token],
    queryFn: ({ signal }) => apiGet<ApiHealth>(base, '/api/health', signal, 5_000),
    enabled: !!base,
    staleTime: 30_000,
    // While the server doesn't answer, ask more often, so "Server offline" clears soon after it is back.
    refetchInterval: (query) => (query.state.status === 'error' ? 10_000 : 60_000),
    retry: 0,
  });
  // Back after failing: the lists that failed with it (Home's "New on server", albums, server playlists) load again on their own.
  const failed = useRef(false);
  useEffect(() => {
    if (q.status === 'error') failed.current = true;
    else if (q.status === 'success' && failed.current) {
      failed.current = false;
      void queryClient.invalidateQueries({ queryKey: ['tracks', base] });
      void queryClient.invalidateQueries({ queryKey: ['albums', base] });
      void queryClient.invalidateQueries({ queryKey: ['server-playlists', base] });
    }
  }, [q.status, base]);
  // A server that requires a token answers health without the track count until it is given one. A Subsonic server
  // refuses every call (HTTP 401 here) when the saved login no longer works, e.g. after a password change.
  const refused = q.isError && q.error instanceof ApiError && q.error.status === 401;
  const needsToken = (!!q.data?.authRequired && !token) || refused;
  return {
    online: !!base && q.status === 'success' && q.data.ok === true && !needsToken,
    needsToken,
    trackCount: q.data?.trackCount ?? 0,
    isLoading: !!base && q.isLoading,
    serverUrl: base,
  };
}

/** Ask the server again now whether it answers (Home's pull to refresh), instead of at the next poll. */
export function recheckServer(): void {
  void queryClient.invalidateQueries({ queryKey: ['health'] });
}

export type ServerTest = {
  ok: boolean;
  /** What answered: Blednify's API, a Subsonic one (Navidrome, Gonic, ...) or Jellyfin. */
  kind?: ServerKind;
  /** The server type it reported (e.g. "navidrome", "jellyfin"), when known. */
  flavor?: string;
  trackCount?: number;
  authRequired?: boolean;
  /** A Subsonic or Jellyfin server answered, and it needs a username and password. */
  needsLogin?: boolean;
  /** Credentials to save for a Subsonic server that accepted the login. */
  subsonic?: SubsonicAuth;
  /** The same for a Jellyfin server (its access token, never the password). */
  jellyfin?: JellyfinAuth;
  error?: string;
};

/** Fresh token auth with a random salt. */
function makeSubsonicAuth(user: string, password: string): SubsonicAuth {
  const salt = Array.from(getRandomBytes(8), (b) => b.toString(16).padStart(2, '0')).join('');
  return subsonicAuthWithSalt(user, password, salt);
}

/** Blednify's health, asked directly (not through `apiGet`, which follows the saved server's kind). */
async function blednifyHealth(base: string, token: string): Promise<ApiHealth | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6_000);
  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${base}/api/health`, { headers, signal: ctrl.signal });
    if (res.status === 401) throw new ApiError(t('Access token was rejected'), 401);
    if (!res.ok) return null;
    const h = (await res.json().catch(() => null)) as ApiHealth | null;
    return h?.name === 'blednify' ? h : null;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    if (ctrl.signal.aborted) throw new ApiError(t('Server did not respond in time'));
    throw toApiError(e);
  } finally {
    clearTimeout(timer);
  }
}

/** True when a Blednify server at `url` answers its health check (used before the demo server is saved). */
export async function blednifyReachable(url: string): Promise<boolean> {
  try {
    return (await blednifyHealth(normalizeServerUrl(url), '')) !== null;
  } catch {
    return false;
  }
}

/** A Jellyfin check of `base`: its result as a ServerTest, or null when the address isn't a Jellyfin server. */
async function testJellyfin(base: string, login: { user: string; password: string } | null): Promise<ServerTest | null> {
  const r = await probeJellyfin(base, login ? { ...login, deviceId: getJellyfinDeviceId() } : null);
  if (!r.isJellyfin) return null;
  if (!login) return { ok: false, kind: 'jellyfin', flavor: 'jellyfin', needsLogin: true, error: t('Jellyfin server found: enter your username and password') };
  if (r.auth) return { ok: true, kind: 'jellyfin', flavor: 'jellyfin', trackCount: r.trackCount, jellyfin: r.auth };
  // The login failed (wrong password) or the account sees no music: say which, and keep the form on Jellyfin.
  return { ok: false, kind: 'jellyfin', flavor: 'jellyfin', needsLogin: !r.noMusic, error: r.error };
}

/**
 * Probes a server address before it is saved: a Blednify server (with an optional access token), or a Navidrome/Subsonic
 * or Jellyfin one (with `login`, whose `kind` says which the form is for). Without a login, finding either reports
 * `needsLogin`. An address that isn't what the form says falls through to the others, so the form can switch kind.
 */
export async function testServer(url: string, token = '', login?: { user: string; password: string; kind?: 'subsonic' | 'jellyfin' }): Promise<ServerTest> {
  const base = normalizeServerUrl(url);
  if (!base) return { ok: false, error: t('Enter a server URL') };
  const problem = serverUrlProblem(base);
  if (problem) return { ok: false, error: problem };
  const credentials = !!login?.user.trim() && !!login.password;
  let reachError: string | undefined;
  if (credentials && login!.kind === 'jellyfin') {
    try {
      const r = await testJellyfin(base, login!);
      if (r) return r;
    } catch (e) {
      reachError = toApiError(e).message;
    }
  } else if (credentials) {
    const auth = makeSubsonicAuth(login!.user, login!.password);
    const r = await probeSubsonic(base, auth);
    if (r.isSubsonic && !r.error) return { ok: true, kind: 'subsonic', flavor: r.type, trackCount: r.trackCount, subsonic: auth };
    if (r.isSubsonic) return { ok: false, kind: 'subsonic', needsLogin: true, error: r.error };
    // Not Subsonic after all: fall through and try Blednify.
  }
  try {
    const h = await blednifyHealth(base, token.trim());
    if (h) {
      if (h.authRequired && !token.trim()) return { ok: false, kind: 'blednify', authRequired: true, error: t('This server needs an access token') };
      return { ok: true, kind: 'blednify', trackCount: h.trackCount ?? 0, authRequired: h.authRequired };
    }
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return { ok: false, kind: 'blednify', error: t('Access token was rejected') };
    reachError ??= errorMessage(e);
  }
  const sub = await probeSubsonic(base, null);
  if (sub.isSubsonic) return { ok: false, kind: 'subsonic', needsLogin: true, error: t('Subsonic server found: enter your username and password') };
  // A credentials-less look at Jellyfin (the form may be on Navidrome while the address is a Jellyfin server).
  if (!(credentials && login!.kind === 'jellyfin')) {
    try {
      const jf = await testJellyfin(base, null);
      if (jf) return jf;
    } catch {
      // Unreachable: reported below.
    }
  }
  return { ok: false, error: reachError ?? t('Not a Blednify, Navidrome or Jellyfin server') };
}

// ---------------------------------------------------------------------------------------------
// Tracks / albums

export function useRemoteTracks(params?: { q?: string; sort?: 'added' | 'title' | 'artist' }): {
  tracks: AppTrack[];
  total: number;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  refetch(): void;
  fetchNextPage(): void;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
} {
  const base = useServerBase();
  const q = params?.q?.trim() ?? '';
  const sort = params?.sort ?? 'added';
  const query = useInfiniteQuery({
    queryKey: ['tracks', base, q, sort],
    queryFn: ({ pageParam, signal }) =>
      apiGet<ApiPage<ApiTrack>>(
        base,
        `/api/tracks${queryString({ q, sort, limit: PAGE_SIZE, offset: pageParam })}`,
        signal,
      ),
    initialPageParam: 0,
    getNextPageParam: nextOffset,
    enabled: !!base,
    staleTime: CATALOG_STALE_MS,
  });
  const ctx = useResolveCtx();
  const tracks = useMemo(
    () =>
      query.data
        ? query.data.pages.flatMap((p) => p.items.map((t) => resolveTrack(fromApiTrack(t, base), ctx)))
        : EMPTY_TRACKS,
    [query.data, base, ctx],
  );
  const { hasNextPage, isFetchingNextPage, fetchNextPage, refetch } = query;
  return {
    tracks,
    total: query.data?.pages[0]?.total ?? 0,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    refetch: () => void refetch(),
    fetchNextPage: () => {
      if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
    },
    hasNextPage,
    isFetchingNextPage,
  };
}

function fetchAllTracks(base: string, signal: AbortSignal): Promise<ApiTrack[]> {
  return fetchAllPages((offset) =>
    apiGet<ApiPage<ApiTrack>>(base, `/api/tracks${queryString({ sort: 'title', limit: 500, offset })}`, signal),
  );
}

/** Every server song, A–Z (Library → Songs). Loaded whole like the albums, so Play all / Shuffle cover all of them. */
export function useAllRemoteTracks(): {
  tracks: AppTrack[];
  isLoading: boolean;
  unreachable: Unreachable;
  refetch(): void;
} {
  const base = useServerBase();
  const q = useQuery({
    queryKey: ['tracks', base, 'all'],
    queryFn: ({ signal }) => fetchAllTracks(base, signal),
    enabled: !!base,
    staleTime: CATALOG_STALE_MS,
  });
  const ctx = useResolveCtx();
  const tracks = useMemo(
    () => (q.data ? q.data.map((t) => resolveTrack(fromApiTrack(t, base), ctx)) : EMPTY_TRACKS),
    [q.data, base, ctx],
  );
  const { refetch } = q;
  return { tracks, isLoading: q.isLoading, unreachable: listUnreachable(q), refetch: () => void refetch() };
}

function fetchAllAlbums(base: string, signal: AbortSignal): Promise<ApiAlbum[]> {
  return fetchAllPages((offset) => apiGet<ApiPage<ApiAlbum>>(base, `/api/albums${queryString({ limit: 500, offset })}`, signal));
}

const EMPTY_ALBUMS: AlbumView[] = [];
const EMPTY_ARTISTS: ArtistView[] = [];

export function useRemoteAlbums(): {
  albums: AlbumView[];
  isLoading: boolean;
  unreachable: Unreachable;
  refetch(): void;
} {
  const base = useServerBase();
  const q = useQuery({
    queryKey: ['albums', base],
    queryFn: ({ signal }) => fetchAllAlbums(base, signal),
    enabled: !!base,
    staleTime: CATALOG_STALE_MS,
  });
  const albums = useMemo(() => (q.data ? q.data.map((a) => fromApiAlbum(a, base)) : EMPTY_ALBUMS), [q.data, base]);
  const { refetch } = q;
  return { albums, isLoading: q.isLoading, unreachable: listUnreachable(q), refetch: () => void refetch() };
}

function fetchAllArtists(base: string, signal: AbortSignal): Promise<ApiArtist[]> {
  return fetchAllPages((offset) => apiGet<ApiPage<ApiArtist>>(base, `/api/artists${queryString({ limit: 500, offset })}`, signal));
}

export function useRemoteArtists(): {
  artists: ArtistView[];
  isLoading: boolean;
  unreachable: Unreachable;
  refetch(): void;
} {
  const base = useServerBase();
  const q = useQuery({
    queryKey: ['artists', base],
    queryFn: ({ signal }) => fetchAllArtists(base, signal),
    enabled: !!base,
    staleTime: CATALOG_STALE_MS,
  });
  const artists = useMemo(() => (q.data ? q.data.map((a) => fromApiArtist(a, base)) : EMPTY_ARTISTS), [q.data, base]);
  const { refetch } = q;
  return { artists, isLoading: q.isLoading, unreachable: listUnreachable(q), refetch: () => void refetch() };
}

/**
 * A server album the app already holds from a list (home, library, an artist page, search). Its header can be
 * drawn on the first frame instead of after the album request, so opening an album does not pop in mid-transition.
 */
function cachedRemoteAlbum(base: string, id: string): ApiAlbum | undefined {
  const find = (list: readonly ApiAlbum[] | undefined) => list?.find((a) => a.id === id);
  const hit = find(queryClient.getQueryData<ApiAlbum[]>(['albums', base]));
  if (hit) return hit;
  for (const key of ['artist', 'search']) {
    for (const [, data] of queryClient.getQueriesData<{ albums?: ApiAlbum[] }>({ queryKey: [key, base] })) {
      const a = find(data?.albums);
      if (a) return a;
    }
  }
  return undefined;
}

export function useAlbum(
  id: string,
  origin: Origin,
): { album: AlbumView | null; tracks: AppTrack[]; isLoading: boolean; unreachable: Unreachable; retry: () => void } {
  const base = useServerBase();
  const seed = useMemo(
    () => (origin === 'remote' && base && id ? cachedRemoteAlbum(base, id) : undefined),
    [origin, base, id],
  );
  const remote = useQuery({
    queryKey: ['album', base, id],
    queryFn: ({ signal }) =>
      apiGet<ApiAlbum & { tracks: ApiTrack[] }>(base, `/api/albums/${encodeURIComponent(id)}`, signal),
    enabled: origin === 'remote' && !!base && !!id,
    staleTime: CATALOG_STALE_MS,
  });
  // Local albums come from SQLite; for remote albums this is the downloaded subset (offline fallback).
  const local = useQuery({
    queryKey: libKeys.album(origin, id),
    queryFn: () => fetchLocalAlbumTracks(origin, id),
    enabled: !!id,
    staleTime: Infinity,
  });
  const remoteTracks = useMemo(
    () => remote.data?.tracks.map((t) => fromApiTrack(t, base)),
    [remote.data, base],
  );
  const tracks = useResolvedTracks(remoteTracks ?? local.data);
  const album = useMemo(() => {
    if (remote.data) return fromApiAlbum(remote.data, base);
    // Not after an error: the album may be gone, and offline the downloaded copies carry their own cover.
    if (seed && !remote.isError) return fromApiAlbum(seed, base);
    return albumsFromTracks(tracks)[0] ?? null;
  }, [remote.data, remote.isError, seed, base, tracks]);
  const isLoading =
    origin === 'remote' ? remote.isLoading && !local.data?.length : local.isLoading;
  const { refetch } = remote;
  const retry = useCallback(() => void refetch(), [refetch]);
  return { album, tracks, isLoading, unreachable: origin === 'remote' ? failedToReach(remote) : false, retry };
}

export function useArtist(
  id: string,
  origin: Origin,
): {
  artist: ArtistView | null;
  albums: AlbumView[];
  tracks: AppTrack[];
  isLoading: boolean;
  unreachable: Unreachable;
  retry: () => void;
} {
  const base = useServerBase();
  const remote = useQuery({
    queryKey: ['artist', base, id],
    queryFn: ({ signal }) =>
      apiGet<ApiArtist & { albums: ApiAlbum[]; tracks: ApiTrack[] }>(
        base,
        `/api/artists/${encodeURIComponent(id)}`,
        signal,
      ),
    enabled: origin === 'remote' && !!base && !!id,
    staleTime: CATALOG_STALE_MS,
  });
  const local = useQuery({
    queryKey: libKeys.artist(origin, id),
    queryFn: () => fetchLocalArtistTracks(origin, id),
    enabled: !!id,
    staleTime: Infinity,
  });
  const remoteTracks = useMemo(
    () => remote.data?.tracks.map((t) => fromApiTrack(t, base)),
    [remote.data, base],
  );
  const tracks = useResolvedTracks(remoteTracks ?? local.data);
  const { artist, albums } = useMemo(() => {
    if (remote.data)
      return {
        artist: fromApiArtist(remote.data, base),
        albums: remote.data.albums.map((a) => fromApiAlbum(a, base)),
      };
    return { artist: artistsFromTracks(tracks)[0] ?? null, albums: albumsFromTracks(tracks) };
  }, [remote.data, base, tracks]);
  const isLoading =
    origin === 'remote' ? remote.isLoading && !local.data?.length : local.isLoading;
  const { refetch } = remote;
  const retry = useCallback(() => void refetch(), [refetch]);
  return { artist, albums, tracks, isLoading, unreachable: origin === 'remote' ? failedToReach(remote) : false, retry };
}

// ---------------------------------------------------------------------------------------------
// Search

export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function useSearch(q: string): {
  tracks: AppTrack[];
  albums: AlbumView[];
  artists: ArtistView[];
  isLoading: boolean;
  /** The server couldn't be searched (offline, down, token refused): results are this device's only. */
  unreachable: Unreachable;
  retry: () => void;
} {
  const base = useServerBase();
  const term = useDebounced(q.trim(), 200);
  const pending = term !== q.trim();
  const local = useQuery({
    queryKey: libKeys.search(term),
    queryFn: () => searchLocal(term),
    enabled: !!term,
    staleTime: 30_000,
  });
  const identity = useStore(settingsStore, serverIdentity);
  const searchKey = ['search', base, term, identity] as const;
  const remote = useQuery({
    queryKey: searchKey,
    queryFn: ({ signal }) => apiGet<ApiSearch>(base, `/api/search${queryString({ q: term, limit: 20 })}`, signal),
    enabled: !!base && !!term,
    staleTime: CATALOG_STALE_MS,
    // Keep the last results while only the text changed; another server's results go at once.
    placeholderData: (prev, prevQuery) => searchPlaceholder(prev, prevQuery?.queryKey, searchKey),
  });
  const ctx = useResolveCtx();
  const { refetch } = remote;
  const retry = useCallback(() => void refetch(), [refetch]);
  const unreachable: Unreachable = !!base && !!term && !pending ? failedToReach(remote) : false;
  return useMemo(() => {
    if (!term)
      return { tracks: EMPTY_TRACKS, albums: EMPTY_ALBUMS, artists: EMPTY_ARTISTS, isLoading: pending, unreachable: false, retry };
    const needle = term.toLowerCase();
    const localTracks = (local.data ?? EMPTY_TRACKS).map((t) => resolveTrack(t, ctx));
    const r = remote.data;
    const remoteTracks = r ? r.tracks.map((t) => resolveTrack(fromApiTrack(t, base), ctx)) : EMPTY_TRACKS;
    const localAlbums = albumsFromTracks(
      localTracks.filter((t) => t.album.toLowerCase().includes(needle) || t.artist.toLowerCase().includes(needle)),
    );
    const localArtists = artistsFromTracks(localTracks.filter((t) => t.artist.toLowerCase().includes(needle)));
    return {
      tracks: dedupeByKey([...localTracks, ...remoteTracks]),
      albums: dedupeById([...localAlbums, ...(r ? r.albums.map((a) => fromApiAlbum(a, base)) : EMPTY_ALBUMS)]),
      artists: dedupeById([...localArtists, ...(r ? r.artists.map((a) => fromApiArtist(a, base)) : EMPTY_ARTISTS)]),
      isLoading: pending || local.isLoading || (!!base && remote.isLoading),
      unreachable,
      retry,
    };
  }, [term, pending, local.data, local.isLoading, remote.data, remote.isLoading, base, ctx, unreachable, retry]);
}
