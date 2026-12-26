/**
 * The pure half of the Jellyfin client (core/jellyfin.ts does the network): the auth header, URL builders, the mapping
 * of Jellyfin items onto Blednify's `/api/*` shapes, error wording and the play-report bodies. No stores, no network and
 * no native modules, so it is unit-tested (test/jellyfin.test.ts).
 *
 * Jellyfin facts this relies on (checked against a real server, see docs/MOBILE_ARCH.md):
 * - Item ids are 32 hex digits (a GUID without dashes). Blednify ids are 16 hex digits and Navidrome's are 22 characters,
 *   so a Jellyfin id never collides with either, and `isJellyfinId` tells them apart.
 * - Time is in ticks: 10,000 per millisecond.
 * - Media URLs carry the access token in the query (`ApiKey` on current servers, `api_key` on older ones; both are sent),
 *   so <audio>, ExoPlayer and image views need no headers.
 */
import type { ApiAlbum, ApiArtist, ApiServerPlaylist, ApiServerPlaylistDetail, ApiTrack } from './api';
import { linesFromTimed, type Lyrics } from './lyrics-pure';
import { msg, t } from '@/i18n';

export type JellyfinAuth = {
  user: string;
  /** The AccessToken Jellyfin issued at sign-in. Lives in the secret store, never in plain settings. */
  token: string;
  userId: string;
  /** Stable per install (see settings.ts), so Jellyfin shows one device and not one per sign-in. */
  deviceId: string;
};

export type ClientInfo = { device: string; version: string };

export const CLIENT_NAME = 'Blednify';
const TICKS_PER_MS = 10_000;
export const msToTicks = (ms: number): number => Math.max(0, Math.round(ms * TICKS_PER_MS));
export const ticksToMs = (ticks: number | undefined | null): number => (typeof ticks === 'number' && ticks > 0 ? Math.round(ticks / TICKS_PER_MS) : 0);

/** Jellyfin item ids: a GUID without dashes. */
export const isJellyfinId = (id: string): boolean => /^[0-9a-f]{32}$/i.test(id);

// --- Auth header and URLs ------------------------------------------------------------------------

/**
 * `MediaBrowser Client="Blednify", Device="…", DeviceId="…", Version="…"[, Token="…"]`. Jellyfin url-decodes the values, so
 * they are url-encoded here: a device name with a quote or a non-ASCII letter can't break the header.
 */
export function authorizationHeader(info: ClientInfo, auth: { deviceId: string; token?: string }): string {
  const q = (v: string) => `"${encodeURIComponent(v)}"`;
  const parts = [`Client=${q(CLIENT_NAME)}`, `Device=${q(info.device)}`, `DeviceId=${q(auth.deviceId)}`, `Version=${q(info.version)}`];
  if (auth.token) parts.push(`Token=${q(auth.token)}`);
  return `MediaBrowser ${parts.join(', ')}`;
}

/** Token in the query for media URLs. Current servers read `ApiKey`; older ones read `api_key`. */
const keyQuery = (auth: JellyfinAuth) => `ApiKey=${encodeURIComponent(auth.token)}&api_key=${encodeURIComponent(auth.token)}`;

/** Containers the app (ExoPlayer, browsers) plays as they are. Jellyfin plays a file untouched when its container is listed. */
const DIRECT_CONTAINERS = 'mp3,aac,m4a,m4b,mp4,flac,alac,ogg,oga,opus,webma,webm,wav,wma,aiff,ape,mka';

/**
 * Where a song streams from: `/Audio/{id}/universal`. `kbps` null = the file as it is (every container above is direct
 * streamed, with Range requests, so seeking works). With `kbps`, Jellyfin converts what is above that rate (lossless
 * files, and lossy ones with a higher bitrate) to AAC at most `kbps`; a song already at or below it is still direct streamed.
 * A converted stream is progressive: Jellyfin ignores Range requests for it, so it can't be seeked.
 */
export function jellyfinStreamUrl(base: string, auth: JellyfinAuth, id: string, kbps?: number | null, forDownload = false, stereo = false): string {
  let url = `${base}/Audio/${encodeURIComponent(id)}/universal?${keyQuery(auth)}&userId=${encodeURIComponent(auth.userId)}&deviceId=${encodeURIComponent(auth.deviceId)}&container=${stereo ? 'aac' : DIRECT_CONTAINERS}`;
  // A converted download is MP3 (constant bitrate, a length the file shows, seekable); the progressive ADTS AAC of a stream isn't.
  const codec = forDownload ? 'mp3' : 'aac';
  if (kbps) url += `&maxStreamingBitrate=${Math.round(kbps * 1000)}&audioCodec=${codec}&transcodingContainer=${codec}&transcodingProtocol=http`;
  if (stereo && kbps) url += '&transcodingMaxAudioChannels=2';
  return url;
}

/**
 * The sign-in a change of connection leaves behind: the previous Jellyfin login when the new connection isn't that same
 * login (another account, another sign-in, or no Jellyfin any more). Only the address changing keeps the token, so it
 * stays valid and nothing is left to revoke. null = nothing to revoke.
 */
export function staleJellyfinLogin(previous: JellyfinAuth | null, next: JellyfinAuth | null): JellyfinAuth | null {
  if (!previous) return null;
  return next && next.token === previous.token ? null : previous;
}

/**
 * A converted stream as HLS: `/Audio/{id}/main.m3u8`, a VOD playlist of 3 s AAC segments with the full length listed up
 * front, so the player can seek (a progressive converted stream can't: it ignores Range and restarts). Jellyfin starts
 * converting at the segment asked for, so a seek costs about half a second. Checked against Jellyfin 12.4.0 (playlist,
 * segments out of order, AAC 44.1 kHz stereo at about the asked rate). Android (Media3) only: browsers can't play HLS in
 * an audio element and the iPhone path is untested. Downloads never use it (a playlist isn't a file): see `jellyfinStreamUrl`.
 * Always converts, so ask only for a song the server would convert anyway.
 */
export function jellyfinHlsUrl(base: string, auth: JellyfinAuth, id: string, kbps: number): string {
  const bps = Math.round(kbps * 1000);
  return (
    `${base}/Audio/${encodeURIComponent(id)}/main.m3u8?${keyQuery(auth)}&userId=${encodeURIComponent(auth.userId)}` +
    `&deviceId=${encodeURIComponent(auth.deviceId)}&mediaSourceId=${encodeURIComponent(id)}&audioCodec=aac` +
    `&audioBitRate=${bps}&maxStreamingBitrate=${bps}&transcodingMaxAudioChannels=2&segmentContainer=ts&transcodingProtocol=hls`
  );
}

export const isJellyfinHlsUrl = (uri: string): boolean => /\/Audio\/[^/?]+\/main\.m3u8(\?|$)/.test(uri);

/**
 * Cover of `id` (a song, album, artist or playlist id; see `coverId`). The size is added by `sizedArtworkUrl` (maxWidth).
 * Images are public on a stock server, but the token goes along for servers that protect them.
 */
export const jellyfinCoverUrl = (base: string, auth: JellyfinAuth, id: string): string =>
  `${base}/Items/${encodeURIComponent(id)}/Images/Primary?${keyQuery(auth)}`;

const COVER_RE = /\/Items\/([0-9a-f]{32})\/Images\/Primary(\?|$)/i;
export const isJellyfinCoverUrl = (uri: string): boolean => COVER_RE.test(uri);
/** The item id inside a Jellyfin cover URL (search history re-signs stored covers with the current token). */
export const jellyfinCoverIdOf = (uri: string): string | null => COVER_RE.exec(uri)?.[1] ?? null;

// --- Wire types (the fields read) ----------------------------------------------------------------

export type JfStream = { Type?: string; Codec?: string; BitRate?: number; SampleRate?: number; BitDepth?: number; Channels?: number };
export type JfSource = { Container?: string; Size?: number; Bitrate?: number; MediaStreams?: JfStream[] };
export type JfNamed = { Id: string; Name?: string };
export type JfItem = {
  Id: string;
  Name?: string;
  Type?: string;
  MediaType?: string;
  Album?: string;
  AlbumId?: string;
  AlbumPrimaryImageTag?: string;
  AlbumArtist?: string;
  AlbumArtists?: JfNamed[];
  Artists?: string[];
  ArtistItems?: JfNamed[];
  IndexNumber?: number;
  ParentIndexNumber?: number;
  ParentId?: string;
  ProductionYear?: number;
  Genres?: string[];
  RunTimeTicks?: number;
  DateCreated?: string;
  DateLastSaved?: string;
  Container?: string;
  ChildCount?: number;
  SongCount?: number;
  AlbumCount?: number;
  ImageTags?: { Primary?: string };
  MediaSources?: JfSource[];
  /** Track gain in dB, from the file's ReplayGain tag (or Jellyfin's loudness scan). */
  NormalizationGain?: number;
  UserData?: { IsFavorite?: boolean };
};
export type JfList = { Items?: JfItem[]; TotalRecordCount?: number };
export type JfLyrics = { Metadata?: { IsSynced?: boolean; Offset?: number }; Lyrics?: { Text?: string; Start?: number }[] };
export type JfPublicInfo = { ServerName?: string; Version?: string; ProductName?: string; Id?: string };

// --- Mapping to Blednify's shapes ----------------------------------------------------------------

/**
 * Cover id by song id, learned from every song mapped here. Jellyfin answers /Items/{id}/Images/Primary only for an item
 * that has the image itself: the album's cover is the album's id, and a song whose cover is only the album's (a folder
 * image) has none of its own. The app builds cover URLs from a song id (stored songs, Android Auto), so the right id is
 * remembered per song; the album's cover is preferred, as it is the one every song of the album shares.
 */
const coverBySong = new Map<string, string>();
/**
 * The id to ask for a song's (or album's, artist's, playlist's) cover. A song not mapped in this run (restored from storage)
 * falls back to its album's id, which has the cover in the usual case: embedded art or a folder image is the album's too.
 */
export const coverId = (id: string, albumId?: string): string => coverBySong.get(id) ?? (albumId && isJellyfinId(albumId) ? albumId : id);

const LOSSLESS_CODEC = /^(flac|alac|wavpack|ape|tta|dsd_.*|pcm_.*|aiff|wav)$/i;

const MIME_BY_CONTAINER: Record<string, string> = {
  mp3: 'audio/mpeg',
  flac: 'audio/flac',
  m4a: 'audio/mp4',
  m4b: 'audio/mp4',
  mp4: 'audio/mp4',
  alac: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/opus',
  wav: 'audio/wav',
  wma: 'audio/x-ms-wma',
  webma: 'audio/webm',
  webm: 'audio/webm',
  aiff: 'audio/aiff',
  aif: 'audio/aiff',
  ape: 'audio/x-ape',
  mka: 'audio/x-matroska',
};

/** "mov,mp4,m4a,3gp" (ffprobe's list for an m4a) → the first name this table knows. */
export function mimeOfContainer(container: string | undefined): string {
  for (const c of (container ?? '').toLowerCase().split(',')) {
    const m = MIME_BY_CONTAINER[c.trim()];
    if (m) return m;
  }
  return 'audio/mpeg';
}

const num = (n: unknown): number | null => (typeof n === 'number' && Number.isFinite(n) ? n : null);

export function mapSong(it: JfItem): ApiTrack {
  const source = it.MediaSources?.[0];
  const audio = source?.MediaStreams?.find((s) => s.Type === 'Audio');
  const cover = it.AlbumPrimaryImageTag && it.AlbumId ? it.AlbumId : it.ImageTags?.Primary ? it.Id : null;
  if (cover) coverBySong.set(it.Id, cover);
  else coverBySong.delete(it.Id);
  const codec = audio?.Codec ?? null;
  const bps = audio?.BitRate ?? source?.Bitrate;
  return {
    id: it.Id,
    title: it.Name || 'Unknown title',
    artist: it.Artists?.length ? it.Artists.join(', ') : it.AlbumArtist || 'Unknown Artist',
    album: it.Album || 'Unknown Album',
    albumId: it.AlbumId ?? it.ParentId ?? '',
    artistId: it.ArtistItems?.[0]?.Id ?? it.AlbumArtists?.[0]?.Id ?? '',
    durationMs: ticksToMs(it.RunTimeTicks),
    trackNumber: it.IndexNumber ?? null,
    discNumber: it.ParentIndexNumber ?? null,
    year: it.ProductionYear || null,
    genre: it.Genres?.[0] || null,
    mimeType: mimeOfContainer(source?.Container ?? it.Container),
    sizeBytes: source?.Size ?? 0,
    bitrate: bps ? Math.round(bps / 1000) : null,
    hasArtwork: !!cover,
    addedAt: it.DateCreated ?? '',
    edited: false,
    codec,
    channels: num(audio?.Channels),
    sampleRate: audio?.SampleRate ?? null,
    bitDepth: audio?.BitDepth || null,
    lossless: !!codec && LOSSLESS_CODEC.test(codec),
    // Jellyfin only reports the track gain; with no peak or album gain the app falls back to what it has.
    rgTrackGain: num(it.NormalizationGain),
    rgTrackPeak: null,
    rgAlbumGain: null,
    rgAlbumPeak: null,
  };
}

export function mapAlbum(it: JfItem): ApiAlbum {
  return {
    id: it.Id,
    title: it.Name || 'Unknown Album',
    artist: it.AlbumArtist || it.AlbumArtists?.[0]?.Name || it.Artists?.[0] || 'Unknown Artist',
    artistId: it.AlbumArtists?.[0]?.Id ?? it.ArtistItems?.[0]?.Id ?? '',
    year: it.ProductionYear || null,
    trackCount: it.ChildCount ?? 0,
    durationMs: ticksToMs(it.RunTimeTicks),
    artworkTrackId: it.ImageTags?.Primary ? it.Id : null,
  };
}

export function mapArtist(it: JfItem): ApiArtist {
  return {
    id: it.Id,
    name: it.Name || 'Unknown Artist',
    albumCount: it.AlbumCount ?? 0,
    trackCount: it.SongCount ?? 0,
    artworkTrackId: it.ImageTags?.Primary ? it.Id : null,
  };
}

/** A playlist (without its songs). Jellyfin tells neither who made it nor whether it is shared, in a list. */
export function mapPlaylist(it: JfItem): ApiServerPlaylist {
  return {
    id: it.Id,
    name: it.Name?.trim() || 'Untitled playlist',
    owner: null,
    comment: null,
    public: false,
    trackCount: it.ChildCount ?? 0,
    durationMs: ticksToMs(it.RunTimeTicks),
    artworkTrackId: it.ImageTags?.Primary ? it.Id : null,
    updatedAt: it.DateLastSaved ?? it.DateCreated ?? '',
  };
}

export function mapPlaylistDetail(it: JfItem, songs: JfItem[]): ApiServerPlaylistDetail {
  const tracks = songs.map(mapSong);
  return { ...mapPlaylist(it), trackCount: tracks.length, tracks };
}

/**
 * `/Audio/{id}/Lyrics` → the app's lyrics. Lines with a start time are synced (when any line has one); the
 * metadata's offset (ticks) is applied like the Subsonic mapping does.
 */
export function mapLyrics(r: JfLyrics | null | undefined): Lyrics | null {
  const lines = (r?.Lyrics ?? []).filter((l) => typeof l.Text === 'string');
  if (!lines.length) return null;
  const plain = lines.map((l) => l.Text!).join('\n').trim() || null;
  const timed = r?.Metadata?.IsSynced !== false && lines.some((l) => typeof l.Start === 'number');
  if (timed) {
    const offset = ticksToMs(r?.Metadata?.Offset);
    const synced = linesFromTimed(lines.map((l) => ({ timeMs: ticksToMs(l.Start), text: l.Text! })), offset);
    return { synced, plain, instrumental: false, source: 'embedded' };
  }
  return plain ? { synced: null, plain, instrumental: false, source: 'embedded' } : null;
}

// --- Query paths ---------------------------------------------------------------------------------

export const TRACK_FIELDS = 'Genres,DateCreated,MediaSources,ProductionYear,ParentId';
const ALBUM_FIELDS = 'ChildCount,ProductionYear,DateCreated';
const ARTIST_FIELDS = 'ItemCounts';
const PLAYLIST_FIELDS = 'ChildCount,DateCreated,DateLastSaved';

export type Query = Record<string, string | number | boolean | undefined>;

export function queryOf(params: Query): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join('&')}` : '';
}

type Scope = { userId: string; libraries: readonly string[] };
/** One music library is the parent of the query; with several, no parent (every `Audio`/`MusicAlbum` the user can see). */
const scoped = (s: Scope): Query => ({ userId: s.userId, parentId: s.libraries.length === 1 ? s.libraries[0] : undefined });

const TRACK_SORT: Record<string, { sortBy: string; sortOrder?: string }> = {
  added: { sortBy: 'DateCreated,SortName', sortOrder: 'Descending' },
  artist: { sortBy: 'Artist,Album,ParentIndexNumber,IndexNumber,SortName' },
  title: { sortBy: 'SortName' },
};

export const songsPath = (s: Scope, o: { q?: string; sort?: string; limit: number; offset: number }): string =>
  `/Items${queryOf({ ...scoped(s), includeItemTypes: 'Audio', recursive: true, fields: TRACK_FIELDS, searchTerm: o.q || undefined, ...(TRACK_SORT[o.sort ?? ''] ?? TRACK_SORT.title), startIndex: o.offset, limit: o.limit })}`;

export const albumsPath = (s: Scope, o: { q?: string; limit: number; offset: number }): string =>
  `/Items${queryOf({ ...scoped(s), includeItemTypes: 'MusicAlbum', recursive: true, fields: ALBUM_FIELDS, searchTerm: o.q || undefined, sortBy: 'SortName', startIndex: o.offset, limit: o.limit })}`;

export const artistsPath = (s: Scope, o: { q?: string; limit: number; offset: number }): string =>
  `/Artists${queryOf({ ...scoped(s), fields: ARTIST_FIELDS, searchTerm: o.q || undefined, sortBy: 'SortName', startIndex: o.offset, limit: o.limit })}`;

/** Items by id (any type), in one request. */
export const byIdsPath = (userId: string, ids: readonly string[], fields = TRACK_FIELDS): string => `/Items${queryOf({ userId, ids: ids.join(','), fields })}`;

export const albumSongsPath = (userId: string, albumId: string): string =>
  `/Items${queryOf({ userId, parentId: albumId, includeItemTypes: 'Audio', recursive: true, fields: TRACK_FIELDS, sortBy: 'ParentIndexNumber,IndexNumber,SortName', limit: 2000 })}`;

export const artistAlbumsPath = (s: Scope, artistId: string): string =>
  `/Items${queryOf({ ...scoped(s), artistIds: artistId, includeItemTypes: 'MusicAlbum', recursive: true, fields: ALBUM_FIELDS, sortBy: 'ProductionYear,SortName', sortOrder: 'Descending,Ascending', limit: 500 })}`;

export const artistSongsPath = (s: Scope, artistId: string): string =>
  `/Items${queryOf({ ...scoped(s), artistIds: artistId, includeItemTypes: 'Audio', recursive: true, fields: TRACK_FIELDS, sortBy: 'Album,ParentIndexNumber,IndexNumber,SortName', limit: 2000 })}`;

export const favouritesPath = (s: Scope, startIndex: number, limit: number): string =>
  `/Items${queryOf({ ...scoped(s), isFavorite: true, includeItemTypes: 'Audio', recursive: true, fields: TRACK_FIELDS, sortBy: 'SortName', startIndex, limit })}`;

export const playlistsPath = (userId: string): string =>
  `/Items${queryOf({ userId, includeItemTypes: 'Playlist', recursive: true, fields: PLAYLIST_FIELDS, sortBy: 'SortName' })}`;

export const playlistSongsPath = (userId: string, id: string): string =>
  `/Playlists/${encodeURIComponent(id)}/Items${queryOf({ userId, fields: TRACK_FIELDS })}`;

export const viewsPath = (userId: string): string => `/UserViews${queryOf({ userId })}`;

/** Ids (in the order given) of the music libraries among the user's views. */
export const musicLibraryIds = (views: JfList | null | undefined): string[] =>
  (views?.Items ?? []).filter((v) => (v as { CollectionType?: string }).CollectionType === 'music').map((v) => v.Id);

/** The id-shaped entries of `ids`; others (Blednify or Navidrome ids restored from storage) are not Jellyfin songs. */
export const jellyfinIds = (ids: readonly string[]): string[] => ids.filter(isJellyfinId);

// --- Errors --------------------------------------------------------------------------------------

export class JellyfinError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    /** `no-music`: signed in, but the account sees no music library. `not-jellyfin`: the address is something else. */
    readonly code: 'no-music' | 'not-jellyfin' | null = null,
  ) {
    super(message);
    this.name = 'JellyfinError';
  }
}

export const NO_MUSIC_MESSAGE =
  msg("This Jellyfin account has no music library. Add one in Jellyfin (Dashboard → Libraries, content type Music) or give this user access to it.");
export const NOT_JELLYFIN_MESSAGE = msg("That address didn't answer like a Jellyfin server");

/** Plain-language message for an HTTP status from Jellyfin. `login`: the request was the sign-in itself. */
export function statusMessage(status: number, login = false): string {
  if (status === 401) return login ? msg('Wrong username or password') : msg('Jellyfin refused the sign-in: sign in again');
  if (status === 403) return login ? msg("This Jellyfin account can't sign in right now (disabled or locked)") : msg('This account may not do that');
  if (status === 404) return msg('Not found');
  if (status === 429) return msg('Jellyfin says too many attempts: wait a moment and try again');
  if (status >= 500) return t('The Jellyfin server had a problem (HTTP {status})', { status });
  return `HTTP ${status}`;
}

/** The server answered and said no to this request (retrying won't change it), as opposed to a failure worth retrying. */
export const isRefusal = (e: unknown): boolean => e instanceof JellyfinError && (e.status === 400 || e.status === 404 || e.status === 410 || e.status === 422);

/** `/System/Info/Public` of a Jellyfin server → its name and version; null for anything else (Emby, Plex, a web page). */
export function parsePublicInfo(v: unknown): { name: string; version: string } | null {
  const i = v as JfPublicInfo | null;
  if (!i || typeof i !== 'object' || typeof i.ProductName !== 'string' || !/jellyfin/i.test(i.ProductName)) return null;
  return { name: i.ServerName ?? '', version: i.Version ?? '' };
}

// --- Play reports --------------------------------------------------------------------------------

export type PlayInfo = { id: string; sessionId: string; positionMs: number; transcoding: boolean; paused?: boolean };

/** Body of POST /Sessions/Playing and /Sessions/Playing/Progress. */
export const playingBody = (p: PlayInfo) => ({
  ItemId: p.id,
  MediaSourceId: p.id,
  PlaySessionId: p.sessionId,
  PositionTicks: msToTicks(p.positionMs),
  IsPaused: !!p.paused,
  IsMuted: false,
  CanSeek: !p.transcoding,
  PlayMethod: p.transcoding ? 'Transcode' : 'DirectStream',
});

/** Body of POST /Sessions/Playing/Stopped. A position at the end of the song is what makes Jellyfin count a play. */
export const stoppedBody = (p: { id: string; sessionId?: string; positionMs: number }) => ({
  ItemId: p.id,
  MediaSourceId: p.id,
  ...(p.sessionId ? { PlaySessionId: p.sessionId } : null),
  PositionTicks: msToTicks(p.positionMs),
});

export const sessionIdOf = (random: string): string => random.replace(/[^0-9a-z]/gi, '').slice(0, 32);

/** Progress is sent at most this often (a sparse heartbeat, so the server doesn't drop the session as idle). */
export const PROGRESS_EVERY_MS = 30_000;
