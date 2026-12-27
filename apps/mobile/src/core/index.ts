// Public API of the core layer — see docs/MOBILE_ARCH.md. UI imports only from '@/core'.

export type {
  AlbumView,
  AppTrack,
  ArtistView,
  DownloadStatus,
  Origin,
  PlayerState,
  Playlist,
  RepeatMode,
  ServerPlaylist,
} from './types';

// Provider
export { CoreProvider } from './provider';
export { serverUrlProblem } from './api';

// Server catalog
export {
  blednifyReachable,
  recheckServer,
  testServer,
  type ServerTest,
  useAlbum,
  useAllRemoteTracks,
  useArtist,
  useRemoteAlbums,
  useRemoteArtists,
  useRemoteTracks,
  useSearch,
  useServerStatus,
  type Unreachable,
} from './catalog';
export { nextUp, upcoming } from './player/upcoming';
export { connectionLabel, unreachablePrefix, useConnection, type Connection } from './connection';

// Search history
export {
  clearSearchHistory,
  pushSearchAlbum,
  pushSearchArtist,
  pushSearchQuery,
  pushSearchTrack,
  removeSearchEntry,
  searchHistoryStore,
  useSearchHistory,
  type SearchHistoryAlbum,
  type SearchHistoryArtist,
  type SearchHistoryEntry,
  type SearchHistoryQuery,
  type SearchHistoryTrack,
} from './search-history';

// Local library
export {
  addToPlaylist,
  createPlaylist,
  deletePlaylist,
  insertIntoPlaylist,
  insertManyIntoPlaylist,
  removeFromPlaylist,
  removeManyFromPlaylist,
  renamePlaylist,
  reorderPlaylist,
  setTracksLiked,
  toggleLike,
  useIsLiked,
  useLikedTracks,
  useLocalAlbums,
  useLocalArtists,
  useLocalTracks,
  usePlaylist,
  usePlaylists,
  useRecentlyPlayed,
} from './library';

// Playlists kept on a Navidrome or Jellyfin server (read-only; "Save a copy" makes a phone playlist)
export { refreshServerPlaylists, saveServerPlaylistCopy, useServerPlaylist, useServerPlaylists } from './server-playlists';

// Listening stats ("Wrapped")
export {
  addDays,
  clearListeningStats,
  dayOf,
  daysBetween,
  daysWithData,
  parseDay,
  personaOf,
  setStatsEnabled,
  syncStats,
  useListeningSummary,
  useStatsState,
  useStatTracks,
  type DayRange,
  type Persona,
  type StatTrack,
  type Summary,
  type TopAlbum,
  type TopArtist,
  type TopTrack,
} from './stats';

// "Made for you" mixes
export { MIX_IDS, MIX_INFO, useMix, useMixes, type Mix, type MixId } from './mixes';

// Player
export { player, startedKbps } from './player/engine';
export { onProgress, progressStore, usePlayButton, usePlayer, useProgress, useProgressSeconds, useSleepTimer } from './player/store';
export {
  formatSleepLeft,
  SLEEP_EXTEND_MIN,
  SLEEP_PRESETS_MIN,
  sleepRemainingMs,
  type SleepTimer,
} from './player/sleep';
export { armLevelControl, gainSupported, setVolume, toggleMute, volumeStore, volumeSupported, type VolumeState } from './player/volume';

// Downloads
export {
  cancelDownload,
  clearFailedDownloads,
  downloadTracks,
  removeDownload,
  retryFailedDownloads,
  useDownloadProgress,
  useDownloadState,
  useDownloads,
  type ActiveDownload,
} from './downloads';

// Import
export { deleteLocalTrack, importFromDevice } from './import/importer';

// Lyrics
export { activeLyricIndex, hasLyrics, useActiveLyric, useLyrics, usePrefetchLyrics, type LyricLine, type Lyrics } from './lyrics';

// Admin (server uploads / delete / rescan)
export {
  cancelUpload,
  checkAdmin,
  clearUploads,
  deleteFromServer,
  dismissMergeSuggestion,
  editTrackInfo,
  mergeArtists,
  pickAndUpload,
  renameArtist,
  unmergeArtist,
  rescanServer,
  retryUpload,
  uploadLocalTracks,
  useUploads,
  type TrackEdit,
  type UploadItem,
  type UploadStatus,
} from './admin';
export { useArtistSearch, useMergeSuggestions, type ArtistPair } from './artist-admin';

// Playlist imports (Spotify / SoundCloud / YouTube links, downloaded by the server)
export {
  cancelImport,
  dismissImport,
  isActive as isImportActive,
  retryImport,
  startImport,
  useImport,
  useImports,
  type ImportEntry,
  type ImportItem,
  type ImportJob,
  type ImportState,
} from './imports';
export { useAdminInfo } from './admin';

// Library backup
export {
  formatLibraryKey,
  normalizeLibraryKey,
  switchLibraryKey,
  syncLibrary,
  useLibrarySync,
} from './library-sync';
export { restoredMessage } from './library-doc';

// Sharing
export {
  parseSharedIds,
  shareableIds,
  sharePath,
  shareUnavailableReason,
  shareUrl,
  useServerTrack,
  useServerTracks,
  type ShareTarget,
} from './share';

// Settings
export {
  isCleartextPublic,
  normalizeServerUrl,
  readLastLogins,
  saveConnection,
  DEMO_SERVER_URL,
  setLite,
  setMascot,
  setNavStyle,
  setVibration,
  vibrationStore,
  useVibration,
  setThemePref,
  addUserTheme,
  updateUserTheme,
  deleteUserTheme,
  themeStore,
  useLite,
  useMascot,
  useNavStyle,
  useServerBase,
  useServerKind,
  useSettings,
  useThemePref,
  type NavStyle,
  type ServerKind,
  type JellyfinAuth,
  type SubsonicAuth,
  type ThemePref,
  type UserTheme,
} from './settings';

// Sound settings (equalizer, spatial, speed, pitch, crossfade)
export {
  deleteEq,
  importEq,
  resetSound,
  saveEq,
  selectEq,
  setAlbumGapless,
  setBand,
  setCrossfade,
  setEqOn,
  setKeepPitch,
  setPitch,
  setPreamp,
  setSkipSilence,
  setSpatial,
  setSpeed,
  toSliders,
  useSound,
  useSoundSupport,
} from './sound';
export {
  BAND_LABELS,
  currentCurve,
  EQ_PRESETS,
  eqName,
  formatDb,
  formatPitch,
  formatSpeed,
  isPresetId,
  MAX_CROSSFADE_S,
  MAX_GAIN_DB,
  MAX_PITCH_ST,
  MAX_SPEED,
  MIN_SPEED,
  soundSummary,
  SPATIAL_OPTIONS,
  SPEED_STEP,
  type EqCurve,
  type SoundSupport,
} from './sound-pure';
export { curveResponse, frequencyGrid, graphicFrom, headroomPreampDb } from './sound-dsp-pure';
export { parseParametricEq } from './sound-autoeq-pure';

// ListenBrainz scrobbling (opt-in)
export {
  connectListenBrainz,
  disconnectListenBrainz,
  setListenBrainzEnabled,
  useListenBrainz,
  type ListenBrainzState,
} from './listenbrainz-sync';
export { LB_TOKEN_URL } from './listenbrainz';

// The current song for a program on the user's computer (opt-in)
export { setNowPlayingShared, useNowPlayingShare } from './now-playing';
export { NOW_PLAYING_GUIDE_URL } from './now-playing-pure';

// Likes made on another app of the same server
export { refreshServerLikes } from './remote-sync';

// Launcher icon
export { APP_ICONS, appIconById, appIconSupported, setAppIcon, useAppIcon, type AppIconId } from './app-icon';

// Looks: colors from cover art, custom album looks
export { useCoverColors, type CoverColors } from './cover-colors';
export { fitAccent, fitGround, LIGHT_INK, DARK_INK } from './cover-palette-pure';
export { albumLookKey, pickAlbumImage, setAlbumLook, TITLE_FONTS, useAlbumLook, useLookImage, type AlbumLook, type TitleFont } from './album-look';
export { coverColorsFor, PLAYER_STYLE_NAMES, PLAYER_STYLES, type CoverColorsMode, type PlayerStyle } from './theme-pref';

// Images (adds the access token for server URLs)
export { fileStorageSupported } from './platform';
export { NATIVE_SIZED_COVERS, coverUriForWidth, sizedArtworkUrl } from './cover-size';
export { imageSourceFor, useImageSource, type ImageSource } from './auth';

// Utilities
export { audioQuality, formatSampleRate, type AudioQuality, type QualityLevel } from './quality';
export { libIndex } from './lib-index';
export { ignoresMediaVolume, LOUDNESS_OPTIONS, NORM_OPTIONS, type Loudness, type NormMode } from './normalize-pure';
export { currentStreamKbps } from './stream-quality';
export { defaultMobileQuality, predictServed, servedSampleRate, QUALITY_NAME, QUALITY_OPTIONS, SEEK_BLOCKED_MESSAGE, skipAheadNote, type StreamQuality } from './stream-quality-pure';
export { flavorStore, savedSubsonicFlavor } from './subsonic-flavor';
export { formatBytes, formatDuration } from './format';
