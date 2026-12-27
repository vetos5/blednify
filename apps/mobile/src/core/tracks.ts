import { useStore } from 'zustand';
import { useMemo } from 'react';

import { trackArtworkUrl, trackStreamUrl, type ApiAlbum, type ApiArtist, type ApiTrack } from './api';
import { libIndex, type DownloadEntry } from './lib-index';
import { absUri, relUri } from './paths';
import { REMOTE_ART_FLAG } from './url-secrets';
import { currentSubsonicIdentity } from './server-identity';
import { getServerBase, useServerBase } from './settings';
import { isSubsonicId } from './subsonic';
import type { AlbumView, AppTrack, ArtistView } from './types';

/** Everything needed to turn a stored/remote track into playable URIs. */
export type ResolveCtx = { base: string; downloads: ReadonlyMap<string, DownloadEntry> };

export const currentCtx = (): ResolveCtx => ({ base: getServerBase(), downloads: libIndex.getState().downloads });

export function useResolveCtx(): ResolveCtx {
  const base = useServerBase();
  const downloads = useStore(libIndex, (s) => s.downloads);
  return useMemo(() => ({ base, downloads }), [base, downloads]);
}

/**
 * Whether `t` plays without the network: an on-device file, or a remote song with a finished download. The same
 * answer as `!!resolveTrack(t).localUri`, without building URLs or a new object, for the player's offline scans
 * over the whole queue.
 */
export function playsOffline(t: AppTrack, downloads: ReadonlyMap<string, DownloadEntry> = libIndex.getState().downloads): boolean {
  return t.origin === 'local' && !t.network ? !!t.localUri : downloads.has(t.key);
}

/**
 * Recompute URIs of a remote track for the current server URL and download state.
 * Local tracks are returned unchanged. Returns the same object when nothing changed.
 */
export function resolveTrack(t: AppTrack, ctx: ResolveCtx = currentCtx()): AppTrack {
  if (t.network) {
    const dl = ctx.downloads.get(t.key);
    const uri = dl ? absUri(dl.file) : null;
    return t.localUri === uri && t.streamUri === (uri ?? '') ? t : { ...t, localUri: uri, streamUri: uri ?? '' };
  }
  if (t.origin === 'local') return t;
  const dl = ctx.downloads.get(t.key);
  const localUri = dl ? absUri(dl.file) : null;
  const artworkUri = dl?.art ? absUri(dl.art) : t.artworkUri && ctx.base ? trackArtworkUrl(ctx.base, t.id, t.albumId) : null;
  const streamUri = localUri ?? (ctx.base ? trackStreamUrl(ctx.base, t.id, undefined, t) : '');
  if (t.localUri === localUri && t.artworkUri === artworkUri && t.streamUri === streamUri) return t;
  return { ...t, localUri, artworkUri, streamUri };
}

export function useResolvedTracks(tracks: readonly AppTrack[] | undefined): AppTrack[] {
  const ctx = useResolveCtx();
  return useMemo(() => (tracks ? tracks.map((t) => resolveTrack(t, ctx)) : EMPTY_TRACKS), [tracks, ctx]);
}

/** Remote results supersede the local subset as soon as the server answers, even when empty. */
export function useCatalogTracks(remote?: readonly ApiTrack[], local?: readonly AppTrack[]): AppTrack[] {
  const ctx = useResolveCtx();
  return useMemo(
    () => remote?.map((t) => fromApiTrack(t, ctx.base, ctx.downloads)) ?? local?.map((t) => resolveTrack(t, ctx)) ?? EMPTY_TRACKS,
    [remote, local, ctx],
  );
}

export const EMPTY_TRACKS: AppTrack[] = [];

/** Build playback URLs once. Catalog views pass the current downloads, sync and import callers keep server URLs. */
export function fromApiTrack(t: ApiTrack, base: string, downloads?: ResolveCtx['downloads']): AppTrack {
  const key = `r:${t.id}`;
  const dl = downloads?.get(key);
  const localUri = dl ? absUri(dl.file) : null;
  return {
    key,
    id: t.id,
    origin: 'remote',
    title: t.title,
    artist: t.artist,
    album: t.album,
    albumId: t.albumId,
    artistId: t.artistId,
    durationMs: t.durationMs,
    trackNumber: t.trackNumber,
    discNumber: t.discNumber,
    year: t.year,
    genre: t.genre,
    composer: t.composer ?? null,
    mimeType: t.mimeType,
    sizeBytes: t.sizeBytes,
    artworkUri: dl?.art ? absUri(dl.art) : t.hasArtwork && base ? trackArtworkUrl(base, t.id, t.albumId) : null,
    streamUri: localUri ?? (base ? trackStreamUrl(base, t.id, undefined, t) : ''),
    localUri,
    addedAt: t.addedAt,
    edited: t.edited ?? false,
    bitrate: t.bitrate,
    codec: t.codec ?? null,
    channels: t.channels ?? null,
    immersive: t.immersive ?? null,
    sampleRate: t.sampleRate ?? null,
    bitDepth: t.bitDepth ?? null,
    lossless: t.lossless ?? false,
    rgTrackGain: t.rgTrackGain,
    rgTrackPeak: t.rgTrackPeak,
    rgAlbumGain: t.rgAlbumGain,
    rgAlbumPeak: t.rgAlbumPeak,
  };
}

export function fromApiAlbum(a: ApiAlbum, base: string): AlbumView {
  return {
    id: a.id,
    origin: 'remote',
    title: a.title,
    artist: a.artist,
    artistId: a.artistId,
    year: a.year,
    trackCount: a.trackCount,
    durationMs: a.durationMs,
    artworkUri: a.artworkTrackId ? trackArtworkUrl(base, a.artworkTrackId) : null,
  };
}

export function fromApiArtist(a: ApiArtist, base: string): ArtistView {
  return {
    id: a.id,
    origin: 'remote',
    name: a.name,
    aliases: a.aliases ?? [],
    merged: a.merged ?? false,
    albumCount: a.albumCount,
    trackCount: a.trackCount,
    artworkUri: a.artworkTrackId ? trackArtworkUrl(base, a.artworkTrackId) : null,
  };
}

/**
 * The Subsonic login a server song belongs to, for the row that saves it: the stamp it already has, else the saved login's
 * when the song's id could be that server's (a song of a Blednify or Jellyfin server in memory is never stamped). Rows are
 * hidden after a switch by this stamp (cover-ids.ts `rowFitsServer`), so two Subsonic servers can't show each other's.
 */
export function serverStampOf(t: AppTrack): string | undefined {
  if (t.origin !== 'remote') return undefined;
  return t.srv ?? (isSubsonicId(t.id) ? (currentSubsonicIdentity() ?? undefined) : undefined);
}

/**
 * Snapshot for persistence: URIs inside the document dir become relative (container path can move). A server song
 * keeps no URL at all (they carry the server login and are rebuilt from the id on every read, `fromStorable`): its
 * `artworkUri` only says whether it has a cover.
 */
export function toStorable(t: AppTrack): AppTrack {
  if (t.origin === 'remote') {
    const srv = serverStampOf(t);
    return { ...t, ...(srv ? { srv } : null), artworkUri: t.artworkUri ? REMOTE_ART_FLAG : null, streamUri: '', localUri: t.localUri && relUri(t.localUri) };
  }
  return {
    ...t,
    artworkUri: t.artworkUri && relUri(t.artworkUri),
    streamUri: t.network ? '' : relUri(t.streamUri),
    localUri: t.network ? null : t.localUri && relUri(t.localUri),
  };
}

const absolutize = (u: string) => (u && !u.includes('://') ? absUri(u) : u);

export function fromStorable(t: AppTrack, base = getServerBase()): AppTrack {
  if (t.origin !== 'local') {
    // Saved by an older version it may still hold URLs with a login: the stream and cover are rebuilt either way.
    return {
      ...t,
      artworkUri: t.artworkUri && base ? trackArtworkUrl(base, t.id, t.albumId) : null,
      streamUri: base ? trackStreamUrl(base, t.id, undefined, t) : '',
    };
  }
  return {
    ...t,
    artworkUri: t.artworkUri && absolutize(t.artworkUri),
    streamUri: absolutize(t.streamUri),
    localUri: t.localUri && absolutize(t.localUri),
  };
}

export const serializeTrack = (t: AppTrack): string => JSON.stringify(toStorable(t));

export function parseTrack(json: string): AppTrack | null {
  try {
    const t = JSON.parse(json) as AppTrack;
    return t && typeof t.key === 'string' ? fromStorable(t) : null;
  } catch {
    return null;
  }
}

export function dedupeByKey<T extends { key: string }>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const it of items) {
    if (seen.has(it.key)) continue;
    seen.add(it.key);
    out.push(it);
  }
  return out;
}

const VARIOUS = 'Various Artists';

/** Group tracks into albums, preserving first-seen order. */
export function albumsFromTracks(tracks: readonly AppTrack[]): AlbumView[] {
  const map = new Map<string, AlbumView>();
  for (const t of tracks) {
    const id = `${t.origin}:${t.albumId}`;
    const a = map.get(id);
    if (!a) {
      map.set(id, {
        id: t.albumId,
        origin: t.origin,
        title: t.album,
        artist: t.artist,
        artistId: t.artistId,
        year: t.year,
        trackCount: 1,
        durationMs: t.durationMs,
        artworkUri: t.artworkUri,
      });
      continue;
    }
    a.trackCount++;
    a.durationMs += t.durationMs;
    a.artworkUri ??= t.artworkUri;
    a.year ??= t.year;
    if (a.artistId !== t.artistId && a.artist !== VARIOUS) a.artist = VARIOUS;
  }
  return [...map.values()];
}

/** Group tracks into artists, preserving first-seen order. */
export function artistsFromTracks(tracks: readonly AppTrack[]): ArtistView[] {
  const map = new Map<string, ArtistView & { albums: Set<string> }>();
  for (const t of tracks) {
    const id = `${t.origin}:${t.artistId}`;
    const a = map.get(id);
    if (!a) {
      map.set(id, {
        id: t.artistId,
        origin: t.origin,
        name: t.artist,
        albumCount: 1,
        trackCount: 1,
        artworkUri: t.artworkUri,
        albums: new Set([t.albumId]),
      });
      continue;
    }
    a.trackCount++;
    a.albums.add(t.albumId);
    a.albumCount = a.albums.size;
    a.artworkUri ??= t.artworkUri;
  }
  return [...map.values()].map(({ albums: _albums, ...rest }) => rest);
}

/** Album order: disc, track number, then title. */
export function compareAlbumOrder(a: AppTrack, b: AppTrack): number {
  return (
    (a.discNumber ?? 1) - (b.discNumber ?? 1) ||
    (a.trackNumber ?? 9999) - (b.trackNumber ?? 9999) ||
    a.title.localeCompare(b.title)
  );
}
