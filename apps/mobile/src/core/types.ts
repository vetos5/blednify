import type { NetworkFile } from './sources/storage-pure';

export type Origin = 'remote' | 'local'; // remote = from server, local = user-imported file

export type AppTrack = {
  key: string; // globally unique: `r:${remoteId}` or `l:${localId}`
  id: string; // remote track id or local id
  origin: Origin;
  title: string;
  artist: string;
  album: string;
  albumId: string; // remote: server albumId; local: `l:` + hash(artist+album)
  artistId: string;
  durationMs: number;
  trackNumber: number | null;
  discNumber: number | null;
  year: number | null;
  genre: string | null;
  composer?: string | null;
  mimeType: string;
  sizeBytes: number;
  artworkUri: string | null; // http(s) URL or file:// — pass straight to expo-image
  network?: NetworkFile;
  streamUri: string; // what the player loads: local file if present, else server stream URL
  localUri: string | null; // file:// when downloaded or imported, else null
  addedAt: string;
  /**
   * The Subsonic server and login this song came from (core/server-identity.ts), stamped when a row is saved. Absent on
   * rows saved before it existed, on songs of a Blednify or Jellyfin server and on-device songs.
   */
  srv?: string;
  /** Server track whose info the admin edited (absent on older snapshots). */
  edited?: boolean;
  /** Stream details from the server (absent on older snapshots and on-device files). kbps / Hz. */
  bitrate?: number | null;
  codec?: string | null;
  channels?: number | null;
  immersive?: 'atmos' | null;
  sampleRate?: number | null;
  bitDepth?: number | null;
  lossless?: boolean;
  /**
   * ReplayGain tags (dB / linear peak). undefined = not asked yet (older copies); null = the file has none.
   * core/normalize-pure.ts turns them into a playback gain.
   */
  rgTrackGain?: number | null;
  rgTrackPeak?: number | null;
  rgAlbumGain?: number | null;
  rgAlbumPeak?: number | null;
};

export type AlbumView = {
  id: string;
  origin: Origin;
  title: string;
  artist: string;
  artistId: string;
  year: number | null;
  trackCount: number;
  durationMs: number;
  artworkUri: string | null;
};

export type ArtistView = {
  id: string;
  origin: Origin;
  name: string;
  /** Other spellings shown as this artist (server artists). */
  aliases?: string[];
  /** Other artists were merged into it (server artists). */
  merged?: boolean;
  albumCount: number;
  trackCount: number;
  artworkUri: string | null;
};

export type Playlist = {
  id: string;
  name: string;
  trackCount: number;
  createdAt: string;
  updatedAt: string;
  artworkUris: string[]; // up to 4 for mosaic; an imported playlist's own cover alone
  /** Server import job this playlist mirrors (Spotify / SoundCloud / YouTube link), else null. */
  importId: string | null;
};

/** A playlist kept on a Subsonic server (read-only in the app; see core/server-playlists.ts). */
export type ServerPlaylist = {
  id: string;
  name: string;
  /** Who made it on the server; playlists other users share show up too. */
  owner: string | null;
  comment: string | null;
  trackCount: number;
  durationMs: number;
  /** The server's own cover (Navidrome draws a mosaic), else empty. */
  artworkUris: string[];
};

export type RepeatMode = 'off' | 'all' | 'one';

export type DownloadStatus = 'none' | 'queued' | 'downloading' | 'done' | 'error';

export type PlayerState = {
  queue: AppTrack[];
  index: number;
  /**
   * Autoplay songs are `queue[autoFrom..]` (see core/player/autoplay.ts): related songs the player added after what
   * the user chose. Equal to the queue length when there are none.
   */
  autoFrom: number;
  current: AppTrack | null;
  /**
   * During a crossfade `current` stays the song that is ending until its last second; this is the one fading in, which
   * the player and the lock screen are on already. Null outside a crossfade.
   */
  mixingInto: AppTrack | null;
  isPlaying: boolean;
  isBuffering: boolean;
  /**
   * A dropped connection is being retried on the current song (from the first failure until it plays, the user
   * pauses, or the retry gives up). Owned by the engine; the play button stays busy for all of it.
   */
  retrying: boolean;
  repeat: RepeatMode;
  shuffle: boolean;
  error: string | null;
  /** Increments on every playback error, so repeated identical messages are still distinguishable. */
  errorId: number;
};
