# Blednify mobile architecture (contract between `core` and `ui`)

Expo SDK 58 · React Native 0.88 (New Architecture, Hermes, React Compiler on) · expo-router · TypeScript strict.
Phones first (Android 16 primary), plus an iPhone web app (PWA hosted by the Blednify server) and a desktop layout for wide screens (`src/ui/desktop`). No ads, no tracking, no analytics, no accounts.

## Ownership

| Path | Owner | Notes |
|---|---|---|
| `src/core/**` | core | data, storage, playback, downloads, import, settings. No JSX except `CoreProvider`. |
| `src/app/**`, `src/ui/**`, `assets/**` | ui | routes, screens, components, theme, icons |
| `app.json`, `package.json`, `bun.lock` | core | ui must NOT edit these; list needed changes in its final report |

Everything the UI needs is imported from the barrel `@/core` (`src/core/index.ts`). UI never imports `expo-audio`, `expo-sqlite`, `expo-file-system` directly.

## Unified track model

```ts
// src/core/types.ts
export type Origin = 'remote' | 'local';           // remote = from server, local = user-imported file
export type AppTrack = {
  key: string;            // globally unique: `r:${remoteId}` or `l:${localId}`
  id: string;             // remote track id or local id
  origin: Origin;
  title: string;
  artist: string;
  album: string;
  albumId: string;        // remote: server albumId; local: `l:` + hash(artist+album)
  artistId: string;
  durationMs: number;
  trackNumber: number | null;
  discNumber: number | null;
  year: number | null;
  genre: string | null;
  mimeType: string;
  sizeBytes: number;
  artworkUri: string | null;   // http(s) URL or file:// — pass straight to expo-image
  streamUri: string;           // what the player loads: local file if present, else server stream URL
  localUri: string | null;     // file:// when downloaded or imported, else null
  addedAt: string;
};
export type AlbumView = { id: string; origin: Origin; title: string; artist: string; artistId: string; year: number | null; trackCount: number; durationMs: number; artworkUri: string | null };
export type ArtistView = { id: string; origin: Origin; name: string; albumCount: number; trackCount: number; artworkUri: string | null };
export type Playlist = { id: string; name: string; trackCount: number; createdAt: string; updatedAt: string; artworkUris: string[] /* up to 4 for mosaic */ };
export type RepeatMode = 'off' | 'all' | 'one';
export type DownloadStatus = 'none' | 'queued' | 'downloading' | 'done' | 'error';
```

## `@/core` public API (exact names)

### Provider
- `CoreProvider({ children })` — wrap the root layout. Sets up QueryClient, opens SQLite + migrations, configures audio session, mounts the hidden player host. Renders `children` immediately (do not block first paint on DB; hooks handle loading).

### Server catalog (react-query, cached, stale-while-revalidate)
- `useServerStatus(): { online: boolean; trackCount: number; isLoading: boolean; serverUrl: string }`
- `useRemoteTracks(params?: { q?: string; sort?: 'added' | 'title' | 'artist' }): { tracks: AppTrack[]; total: number; isLoading: boolean; isError: boolean; error: unknown; refetch(): void; fetchNextPage(): void; hasNextPage: boolean; isFetchingNextPage: boolean }`
- `useRemoteAlbums(): { albums: AlbumView[]; isLoading: boolean; refetch(): void }`
- `useAlbum(id: string, origin: Origin): { album: AlbumView | null; tracks: AppTrack[]; isLoading: boolean }`
- `useArtist(id: string, origin: Origin): { artist: ArtistView | null; albums: AlbumView[]; tracks: AppTrack[]; isLoading: boolean }`
- `useSearch(q: string): { tracks: AppTrack[]; albums: AlbumView[]; artists: ArtistView[]; isLoading: boolean }` — merges local + remote, local first, deduped by key, debounced internally (~200ms).

### Local library (SQLite-backed, reactive — hooks re-render on change)
- `useLocalTracks(): AppTrack[]` — imported files + downloaded remote tracks, newest first
- `useLocalAlbums(): AlbumView[]`
- `useLikedTracks(): AppTrack[]`, `useIsLiked(key: string): boolean`, `toggleLike(track: AppTrack): Promise<void>`
- `useRecentlyPlayed(limit?: number): AppTrack[]` (recorded automatically by the player after 3 s of playback)
- `usePlaylists(): Playlist[]`, `usePlaylist(id: string): { playlist: Playlist | null; tracks: AppTrack[] }`
- `createPlaylist(name: string): Promise<string /* id */>`, `renamePlaylist(id, name)`, `deletePlaylist(id)`, `addToPlaylist(id, tracks: AppTrack[])`, `removeFromPlaylist(id, index: number)`, `reorderPlaylist(id, from: number, to: number)` — all `Promise<void>`

### Player
- `player` (imperative singleton object):
  `playTracks(tracks: AppTrack[], startIndex?: number, opts?: { shuffle?: boolean }): void`,
  `togglePlay()`, `play()`, `pause()`, `next()`, `previous()` (restart if > 3 s in), `seekTo(ms: number)`,
  `playNext(tracks: AppTrack[])`, `addToQueue(tracks: AppTrack[])`, `removeFromQueue(index: number)`, `moveInQueue(from: number, to: number)`, `jumpTo(index: number)`,
  `setRepeat(mode: RepeatMode)`, `cycleRepeat()`, `toggleShuffle()`
- `usePlayer<T>(selector: (s: PlayerState) => T): T` — zustand selector hook, where
  `PlayerState = { queue: AppTrack[]; index: number; autoFrom: number /* queue[autoFrom..] are autoplay songs */; current: AppTrack | null; isPlaying: boolean; isBuffering: boolean; repeat: RepeatMode; shuffle: boolean; error: string | null; errorId: number /* increments per error */ }`
- `useProgress(): { positionMs: number; durationMs: number }` — ~4 Hz, isolated so only progress UI re-renders
- Background playback + lock-screen / notification controls with title, artist, artwork are core's job.
- Queue + position persisted (MMKV) and restored paused on cold start.
- Autoplay (Settings → Playback, on by default): when what the user played runs out (one song, the end of an album)
  the queue continues with related songs: same artist, then same album, then the rest of the library (server when it
  answers, else this device's songs), each group shuffled. They are the queue's tail (`autoFrom`), shown as
  "Autoplay" after Up next; queued songs go before them; none while repeat is on (`autoplay.ts`).
- Audio backend: `core/player/audio.ts` (expo-audio) / `audio.web.ts` (web: ONE reused `<audio>` element + Media
  Session, so iOS keeps auto-advancing with the screen locked). The engine only talks to that module.
- Android Cast uses the alternate audio backend in `modules/cast`. The app owns the queue and listening state.
  Cast reports the current song and clock and can preload one following item. Its foreground service supplies a
  remote-volume Android media session, and the existing library session exposes Cast transport to widgets and Android Auto.
  Discovery runs only while Audio output is open. Android 17 can ask for `ACCESS_LOCAL_NETWORK` there. Wi-Fi and network
  state permissions choose the local interface, the multicast permission supports discovery on older Android releases,
  and the playback foreground service and locks keep the sender and file relay available while casting.
  Blednify serves short-lived signed URLs. Local files and streams requiring reusable credentials use a Wi-Fi listener
  restricted to the selected receiver IP and random item paths. Loss pauses the phone at the last confirmed position.
  Reconnection checks the receiver session and an owner marker before adopting playback. Listening rooms require local output.
- Engine decisions that don't need native are pure and unit-tested: `window.ts` (native window, Next/Previous
  index steps), `reach.ts` (offline vs back online), `stall.ts` (watchdog: hung connection → retry in the same
  player, wedged player → new player; how an error is taken), `upcoming.ts` (what the Queue shows next, repeat-all
  wrap included), `autoplay.ts` (when autoplay fills, which songs, how the tail behaves). `normalise.ts` holds the
  engine's normalisation helpers (the Loudness pre-amp, the lookup of tags for songs saved without them).
  `test/real/` runs the Jellyfin client and sync against a real server (`JELLYFIN_URL=… bun run test:real`; skipped
  otherwise and kept out of `bun run test`).
  The patched expo-audio's HTTP read timeout is 60 s (OkHttp's 10 s default is shorter than a first-time conversion of
  a long lossless file on a slow server), and the watchdog gives such a song one 45 s window instead of a quiet
  retry at 8 s (`loadWindowMs`), which would restart the conversion from nothing; a dead network is still caught
  by the server probe.

- Streaming quality (Settings → Playback; `stream-quality-pure.ts` + `stream-quality.ts`): separate Wi-Fi (default
  Original) and mobile-data choices, one choice on the web (mobile data defaults to Normal on a Blednify server and on a Subsonic server
  known to start a converted stream at a second, `defaultMobileQuality` with `subsonicSeeksByOffset`; Original on Jellyfin and other
  Subsonic servers; only while the user never chose); Original / High 256 / Normal 160 / Low
  96 kbps. `trackStreamUrl(base, id, kbps = currentStreamKbps())` is the only place stream URLs are made, so the
  player, downloads and Android Auto agree: `?kbps=` on a Blednify server, `maxBitRate` on Subsonic, `maxStreamingBitrate` +
  AAC on Jellyfin's `/Audio/{id}/universal`, nothing for Original. The network comes from `net-kind.ts` (started by the engine; unknown counts as the lower choice). A
  change re-plans only the slots after the current one: `planWindow` never replaces the playing slot, so the song
  that is playing is never restarted. A converted Navidrome stream is progressive (`Accept-Ranges: none`) and ExoPlayer would
  restart it on a seek, so a seek (and a load heading for a saved place) there reloads the song with `timeOffset=<s>` on
  `stream.view` (`streamStartMs`, `withTimeOffset`; Navidrome 0.65 answers a stream that starts at the offset, probed with
  curl + ffprobe, `X-Content-Duration` stays the full length): the engine's `streamOffsetMs` is where the loaded stream starts,
  native's clock plus it is the song's position, and the duration shown is the song's own. The window is rebuilt around the
  song, so the next one is still gapless, and what was heard so far carries over. Only a server whose ping `type` is
  `navidrome`, or whose `getOpenSubsonicExtensions` lists `transcodeOffset` (Codetta 0.22: probed, a converted stream starts
  at the offset, an unconverted one ignores it), does this (`subsonic-flavor.ts` `subsonicSeeksByOffset`, asked once per login and kept
  with the type in `flavorStore.byOffset`; a failed ask leaves it unknown, which means no); any other converted Navidrome/Jellyfin stream keeps
  `seekBlockedOnConverted` (the seek is ignored and the UI says why). Downloads are made at "Download quality" on every server (`downloadKbps`). A converted download from Navidrome or Jellyfin is asked for as MP3 (`trackStreamUrl(..., forDownload)`: `format=mp3`, or `audioCodec=mp3&transcodingContainer=mp3`): checked with curl + ffprobe/ffmpeg on Navidrome 0.65 and Jellyfin 12.4, the default (Opus, ADTS AAC) comes out above the asked rate or with a wrong duration (ADTS: 322.6 s for a 308 s song), MP3 comes out at the asked rate with the right length and decodes from any offset; a dropped connection ends the chunked answer in an error (curl exit 18), never in a short file that passes for whole. Downloads record what they are (`downloads.quality`,
  `DownloadEntry.served`), so the About-the-file card and `audioQuality(track, served)` show the copy on the phone.
- Volume normalisation (Settings → Playback; `normalize-pure.ts`): Off / Song / Album / Auto (default). Linear
  gain `10^((dB + pre-amp)/20)`, limited by the peak and capped at 1.0 (player volume can't amplify); no tags = 1.0.
  The pre-amp is the Loudness setting (Quiet 0 / Standard +2 default / Loud +4 dB): loud masters are cut less, and the
  cap and the peak limit still apply after it, so it can't clip. The engine's
  output volume is `sleepGain × normGain` (`outputGain`), set whenever the current song changes; copies saved before
  the server sent tags are filled in by the prune/refresh pass and, for the current and next songs, looked up once.
  On Android the engine also tells the patched expo-audio the gain of every song in the native window
  (`setItemGains`, re-sent when the window is edited or the sleep fade changes), and native sets the volume in
  `onMediaItemChanged` itself, so a song that starts without the app being awake (screen off, gapless) plays at its own
  level from its first sample instead of a JS round-trip later. JS still sets the volume too; it is the fallback and
  the only path on the web and iPhone. On the web `volume.web.ts` sets the shared <audio> element's volume; Safari on
  iPhone/iPad ignores that (`ignoresMediaVolume`), so there `gain-graph.web.ts` routes the element once through a
  Web Audio GainNode (`createMediaElementSource`) and the level is the node's gain. Only for a same-origin source (a
  cross-origin one without CORS would come out silent, and a routed element can't be un-routed) and only once a tap
  has started the AudioContext (`armLevelControl` from `startCore` listens for it; the context is re-resumed when iOS
  interrupts it). Other browsers and other-origin sources keep the element's volume.
- Seeks from outside the app (lock screen, notification, Android Auto, media keys, the browser's media session) take the
  in-app path. A converted Navidrome/Jellyfin stream is one ExoPlayer can't seek (it would restart the song), so on
  Android the engine names those songs to the patched expo-audio (`setSeekRelay`, by URI, re-sent when the window is
  edited; `seekRelayItem` in stream-quality-pure.ts); `PlaylistSessionPlayer.seekTo` on such a song emits `remoteSeek`
  instead of seeking, and `seekFromOutside(ms, true)` turns it into `seekTo(ms)`: a reload at `timeOffset` on Navidrome,
  ignored on a server that can't start a stream part-way. JS's own native seeks don't go through the session player and
  are unaffected. A converted stream has no length header, so ExoPlayer calls it live: no duration, position -1, no seek
  command, no scrubber. For the songs JS can reload at a place (Navidrome, length known) `setSeekRelay` also carries the
  song's length and where the loaded stream starts (`offsetMs`, from `timeOffset`); the session player then reports it as
  an ordinary seekable song (not live, `COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM`) with the song's clock (offset + the stream's
  position, length from JS) and `remoteSeek`'s position is a place in the song. The web gets the same entries
  (`setSeekRelay` in audio.web.ts keeps them by URL): its media session's `setPositionState` then reports the song's length and
  clock (`sessionPosition`: the stream's `offsetMs` plus the element's time, since the element's own clock starts where the
  stream starts and its length is unknown) and its `seekto` is a place in the song (`seekFromOutside(ms, true)`); a song
  without an entry keeps the element's own clock and `seekto` adds the stream's start.

### Web app (iPhone via Safari → Add to Home Screen)
- Same code base, `expo export -p web`, hosted by the server (`WEB_DIR`). Streams only:
  `fileStorageSupported` (from `@/core`) is false there and the UI hides import, downloads and upload.
- Auth: `web-session.ts` trades the listen token for an HttpOnly cookie (`POST /api/session`) because media
  elements cannot send headers; image sources carry no headers on web.
- Platform files: `*.web.ts` siblings (`audio`, `lock-art`); `paths.ts` returns a never-matching prefix on web.

### Downloads (server → device, offline)
- `downloadTracks(tracks: AppTrack[]): void` (ignores local/already-downloaded), `cancelDownload(key)`, `removeDownload(key): Promise<void>`
- `useDownloadState(key: string): { status: DownloadStatus; progress: number /* 0..1 */ }`
- `useDownloads(): { active: { track: AppTrack; status: DownloadStatus; progress: number }[]; completedCount: number; bytesUsed: number }`
- Downloaded files live in app document storage; once downloaded a remote track's `streamUri`/`localUri` point to the file everywhere.

### Import (user's own files, local; uploaded only on request in admin mode)
- `importFromDevice(): Promise<{ imported: number; skipped: number }>` — system picker, multi-select audio, copies into app storage, reads tags (title/artist/album/duration/embedded artwork) with filename fallback `Artist - Title.ext`.
- `deleteLocalTrack(key: string): Promise<void>`

### Lyrics
- `useLyrics(track: AppTrack | null): { lyrics: Lyrics | null; isLoading: boolean; isError: boolean }` — server tracks via `GET /api/tracks/:id/lyrics`; imported tracks from their embedded tag, then LRCLIB when `lyricsOnline`. Answers are cached in MMKV so downloaded tracks keep lyrics offline. Parsing (word times, `v1:`/`v2:`, `[bg: …]`, translations) is all in `core/lyrics-pure.ts`; `useLyrics` applies the song's timing nudge, the page's options live in `core/lyrics-prefs.ts`, its parts in `ui/components/lyrics/`.
- `activeLyricIndex(lines, positionMs): number`, `hasLyrics(l): boolean`

### Admin (only shown when `adminMode` is on)
- `checkAdmin(url?, token?)`, `rescanServer()`, `deleteFromServer(track)`
- `pickAndUpload(): Promise<number>` (system picker → upload queue), `uploadLocalTracks(tracks)` (imported tracks → server)
- `useUploads(): { items: UploadItem[]; active: number; maxUploadBytes: number | null }`, `retryUpload(id)`, `cancelUpload(id)`, `clearUploads()`
- Uploads run one at a time over `XMLHttpRequest` (progress), sending only the admin token.

### Settings (MMKV, synchronous)
- `useSettings()`: `serverUrl`, `accessToken`, `downloadOnWifiOnly`, `adminMode`, `adminToken`, `lyricsOnline`, `streamQualityWifi` / `streamQualityMobile` / `streamQualityWeb`, `downloadQuality`, `normalization`, `loudness` and their setters (`saveConnection(url, token)` saves server + access token together)
- `testServer(url: string): Promise<{ ok: boolean; trackCount?: number; error?: string }>`
- Default `serverUrl` = `process.env.EXPO_PUBLIC_API_URL ?? ''`. Empty url ⇒ app works fully offline with local library; remote hooks return empty, `online: false`.

### Jellyfin (checked against Jellyfin 12.4.0, 2026-12-15)
`core/jellyfin.ts` (network, `jellyfinGet`) and `core/jellyfin-pure.ts` (header, URL builders, mappers, play bodies;
`test/jellyfin.test.ts`) are an adapter like the Subsonic one: `apiGet` hands every `/api/*` path to it and it answers
in Blednify's JSON shapes, so the screens, Android Auto and downloads don't know the server kind (`serverKind` gates the
rest: no backup, share, stats upload or admin).
- Sign-in: `POST /Users/AuthenticateByName` with `Authorization: MediaBrowser Client, Device, DeviceId, Version`. The
  DeviceId is generated once and kept (`getJellyfinDeviceId`), so the server lists one device. The access token and
  user id are in the secret store (`settings.jellyfin`). Wrong password, unreachable server and "no music library"
  have their own messages (`statusMessage`). Only libraries whose type is music are read (`musicLibraries`, cached).
  `saveConnection` ends the sign-in it replaces or drops with `POST /Sessions/Logout` (`jellyfinLogout`, 3 s, best effort;
  `staleJellyfinLogin` decides: only an unchanged token, i.e. just a new address, is kept).
- Ids are 32 hex digits (`isJellyfinId`), never equal to Blednify's 16 or Navidrome's 22 characters, so downloads,
  Android Auto media ids and the like/queue stores can't collide; ids of another kind are filtered out. Time is in
  ticks (10,000 per ms).
- Media URLs carry the token in the query (`ApiKey`, and `api_key` for older servers; 12.4 rejects `api_key`).
  Streams: `/Audio/{id}/universal?container=…` (direct, Range works) and, for a capped quality, `maxStreamingBitrate`,
  `audioCodec=aac`, `transcodingContainer=aac`, `transcodingProtocol=http`. Such a transcode is chunked and
  `Accept-Ranges: none`: it can't be seeked beyond what was played, on any container (a server limit; Original and
  downloads seek). Covers: `/Items/{id}/Images/Primary?maxWidth=`, album id first (`coverId`) because a song without
  its own picture answers 404 on the song id.
- ReplayGain comes from `NormalizationGain` (track gain). Lyrics: `/Audio/{id}/Lyrics` (404 = none), then LRCLIB.
- Likes: `fetchFavourites` + `setFavourite` through the same three-way merge as Subsonic (`mergeStars`, `settleStars`,
  with read-back, `jellyfin-plan.ts`). Playlists are read-only.
  The merge never removes a server's star or favourite just because a like is missing here: only for a song with an unlike
  recorded on this device (`fetchUnlikedIds`, the `sync_tombstones` of `toggleLike`), so a fresh login, the first round after a
  switch (no baseline for that server) or a baseline that outlived a cleared database can't cost the server its data.
- Plays (`jellyfin-sync.ts`, `remote-sync.ts` picks the kind): `/Sessions/Playing` at the start, `/Progress` every
  30 s, `/Sessions/Playing/Stopped` at the end, only when "Report plays" is on. Jellyfin counts a play at the Start
  (play count + played flag) and a Stopped alone doesn't, so only a play whose Start never arrived is queued
  (`jellyfin.plays`, drained by `flushPlays`) and sent with `/UserPlayedItems/{id}?datePlayed=` so the date is kept.

### Discord status
- `core/now-playing.ts` (rules in `now-playing-pure.ts`): opt-in, Blednify servers only. PUTs the current song to `/api/now-playing`
  under a random status key when it starts, resumes, is sought or repeats, and DELETEs it on pause. Driven by player and
  progress updates, not timers. The key exists only while the switch is on. `tools/discord` on the computer reads it with that key.

### Tokens and privacy (checked 2026-12-12)
- The server (listen) token, admin token, Subsonic or Jellyfin login and ListenBrainz token live in the Android Keystore
  through `expo-secure-store` (`core/secrets.ts`; the logic and its tests are `core/secret-store.ts` and
  `test/secret-store.test.ts`). `secrets.migrateAll()` runs at import and moves every plain MMKV copy to the
  Keystore; a Keystore that fails keeps the value in MMKV rather than signing the user out. MMKV is append-only
  (a removed value's bytes stay in `files/mmkv/blednify`) and `trim()` alone leaves them behind the data, so once
  a plain copy was dropped and none is left, `compactStorage` runs once: `trim()`, append a zero-filled value as big as
  the file (overwrites everything behind the data), remove it, `trim()` again. Only ordinary MMKV writes, each valid on
  its own, so a crash half-way loses nothing; a `secrets.scrubPending` marker makes the next start retry (checked
  against MMKV core 2.4 on Linux: `trim()` alone left the old token in the file, the sequence removed it). Settings are loaded synchronously at import
  (`SecureStore.getItem`), so the JS of an Android Auto headless start has them before any screen. Native code can't
  call expo-secure-store, and the car's cover requests may arrive while no JS runs, so the Android Auto snapshot
  (`files/blednify-auto-library.json`, written by `AutoLibrary` in the expo-audio patch) keeps its own copy of the
  server login for `AutoArtProvider`: sealed with an AES-GCM key in the Android Keystore (`AutoSecret`, alias
  `blednify.auto.art`) as `authEnc`, never in plain text. A v0.2.0 file with a plain `auth` is rewritten sealed
  when the library first loads. If the Keystore can't seal, the file carries no login and server covers wait for
  JS to publish again. The login is a `Bearer` token for a Blednify server and, for Navidrome and Jellyfin (which take it in the
  URL), a query string (`?u=…&t=…&s=…` or `?ApiKey=…&api_key=…`): the cover URLs in the tree carry none (`auto-tree.ts`
  `art` strips it) and `AutoArtProvider` appends it when it fetches, so the file works headless as before; `AutoLibrary`
  also strips such parameters from any `art` it writes, which cleans the saved folders of an older file. Android backup is off
  (`allowBackup: false`). The library backup key stays in MMKV on purpose (it is the user's shown recovery key).
- A server rescan shows up without a pull to refresh (`core/library-watch.ts`, started from `startCore`): the health query
  (every minute while open, and on return to the foreground) carries the song count; when it differs from the last one
  seen for that server, the catalog queries (`tracks`, `albums`, `artists`, `album`, `artist`, `search`) are invalidated,
  at most once per 30 s (later changes wait for the window). The first answer is only a baseline; Subsonic and Jellyfin servers,
  unreachable servers and answers without a count do nothing.
- Android Auto's lazy folders ("New on server", Albums, Artists, searches, server playlists, album and artist pages) are
  answered by JS (`browse` request, `setAutoChildren`). A cold start can take JS longer than the car waits (12 s,
  `LAZY_TIMEOUT_MS`), so `AutoLibrary` keeps the last real answer of each folder in the same snapshot file (`lazy`:
  16 folders, 100 items each) and serves it when JS isn't listening yet (at once, JS refreshes behind it and
  `notifyChildrenChanged` updates the car if the list differs) and on the timeout. Answers JS marks `transient`
  (server unreachable, the "Couldn't reach your server" stand-in) and empty answers never replace a saved list that
  had items. The copy holds titles and cover URLs only, with no login in them; the login stays sealed as `authEnc`.
  Saving another kind of server (Blednify / Navidrome / Jellyfin) makes JS call `clearAutoFolders` (`AutoLibrary.clearLazy`),
  which forgets those saved lists and rewrites the file with the published tree kept, so the car is never shown the old
  server's albums and artists.
- The wipe after the login scrub (`db-wipe.ts`: checkpoint, VACUUM, truncate the WAL) is retried until it has finished once:
  MMKV flag `db.scrubWiped` is set only after every step succeeded, and any open without it (a database already past
  `CREDENTIAL_SCRUB_VERSION`, a build older than the flag, an interrupted or failed wipe) runs it again; a new database
  sets the flag without a wipe. `CREDENTIAL_SCRUB_VERSION` is a named number (7) pinned to the scrub's SQL by a test.
- The id-shape test (`isSubsonicId`, `coverIdFits`) is a guess, so a Subsonic server's own answers overrule it: when more
  than half of a page of its songs (3 or more) have a Jellyfin or Blednify shape, `id-shapes.ts` turns the test off for that
  address + login (kv `subsonic.idShapesOff`, kept across launches, server queries rebuilt once). It never turns itself on again.
- Codetta (OpenSubsonic, ping `type` "codetta", probed against 0.22 with `apps/mobile/test/real/subsonic-check.ts`, which also
  runs on Navidrome): ids are `s-`/`a-`/`r-` plus the base64url of the file path or names (up to ~250 characters for a long
  non-Latin path) and `mix-…` for mixes, so `cover-ids.ts` knows that shape as a Subsonic one and `downloadStem` (download-names.ts)
  keeps a long id from becoming a file name over 255 bytes. Mixes are `getPlaylists` entries (`readonly`), so they show as server
  playlists. Durations are whole seconds, lyrics come as `structuredLyrics` by line (an enhanced-LRC word tag left in
  the text becomes word times: `linesFromTimed`), converted streams are chunked with no length, and `timeOffset` is ignored on an unconverted
  stream (`seekBlockedOnConverted` is false there, so the app never sends one).
- After a switch the old server's rows are hidden, not deleted: `onSavedServer` (library.ts) drops the server songs of
  `fetchRecents`, `fetchLikes` and the car's playlist lists whose id `rowFitsServer` (cover-ids.ts) says the saved server
  could not have made, unless they play from the phone (a file or a finished download). The rows stay in SQLite, so
  switching back shows them again, and `resetServerQueries` refetches the lists on the switch. In-app playlists still
  list every song they hold: their rows are addressed by position (remove, reorder), which a filtered list would shift.
  Two Subsonic servers (Navidrome and Codetta, or one server under two users) make ids of the same shape, so a saved
  server song also carries `srv`, a hash of the normalised address and the username (`server-identity.ts`; never the password or
  token), stamped by `toStorable`/queue rows when it is saved: `rowFitsServer` then compares it with the saved login's, and a row
  with no stamp (saved before it existed) is judged by its id's shape. `claimUnstampedRows` (library.ts, run at startup and on a
  login change, once per login) stamps those old rows with the saved login, so they stay with it after the next switch.
  The id is the key of `likes` and `recents`, so a song two logins of one server both played is a single row (the last login's).
  The push only reaches browsers that subscribed: media3 1.9.1 keeps the subscriptions of `MediaLibrarySession`, filled by
  `Callback.onSubscribe`, which runs for androidx `MediaBrowserCompat` clients (Android Auto) but never for platform
  `android.media.browse.MediaBrowser` ones. `AudioMediaSessionCallback.onSubscribe` accepts every id for an allowed
  browser (the default rejects ids `onGetItem` can't resolve as browsable), and `BlednifyAuto` logs (debug)
  `onSubscribe <package> to <id>` and `push folder <id> (<n> items) to <k> subscribed browsers`.
- A Blednify server's tokens travel only as `Authorization: Bearer` headers (`authHeadersFor`), never in a URL, so they
  don't show up in server logs, ExoPlayer errors or the lock-screen session. Nothing logs headers or settings. A Navidrome
  or Jellyfin login has to ride in the stream and cover URLs (their protocols), so those URLs exist only in memory: a
  server song is saved without any (`toStorable` stores `streamUri: ''` and `artworkUri: 'art'` as "has a cover";
  `fromStorable`/`resolveTrack` rebuild both from the id with the current login), the same for the search history
  (`stripUrlSecrets`; covers are signed again when read), Android Auto's snapshot (above) and the download queue.
  SQLite migration 7 and the first read of the search history and download queue scrub what an older version saved
  (`test/persisted-secrets.test.ts` asserts that no login reaches persisted data). Error text is redacted
  (`core/redact.ts`).
- Web: no Keystore, tokens stay in MMKV (localStorage), so a script injected into the page could read the listen token; the page loads only
  its own bundles (no third-party script). Media elements use the HttpOnly `blednify_listen` cookie
  (`SameSite=Strict`, `Path=/api`). The service worker never touches `/api/`, so no authenticated response or
  stream is cached.
- The server slows token guessing (`apps/server/src/auth-limit.ts`, see API.md).

### Utilities
- `formatDuration(ms: number): string` (`3:07`, `1:02:03`), `formatBytes(n: number): string`

## Routes (ui)

```
src/app/_layout.tsx            Root Stack inside CoreProvider + GestureHandlerRootView; dark theme; StatusBar light
src/app/(tabs)/_layout.tsx     Tabs: Home · Search · Library; MiniPlayer docked above tab bar
src/app/(tabs)/index.tsx       Home: greeting, recently played, quick picks, server new additions, albums rail
src/app/(tabs)/search.tsx      Instant search (local + server), genre/browse tiles when empty
src/app/(tabs)/library.tsx     Filters: Playlists · Albums · Liked · Downloaded · On this device; import button
src/app/player.tsx             Full-screen Now Playing (modal, swipe down to dismiss)
src/app/queue.tsx              Queue with drag reorder / swipe remove
src/app/lyrics.tsx             Full-screen synced lyrics (auto-scroll, tap a line to seek); peek card on the player
src/app/upload.tsx             Admin: upload files to the server with per-file progress
src/app/album/[id].tsx         ?origin=remote|local
src/app/artist/[id].tsx        ?origin=remote|local
src/app/playlist/[id].tsx
src/app/downloads.tsx
src/app/settings.tsx           Server URL + tokens, Wi-Fi only downloads, lyrics, admin mode (token, upload, rescan), storage, about
```

## Android TV

The same APK. `isTv` (`ui/tv/tv.ts`) is Android with `Platform.isTV`; there is no react-native-tvos fork.

- `modules/tv` adds what stock React Native lacks for a remote: the focus ring, focus scopes (first focus, restore on
  Back, trap in sheets, screens underneath blocked), Menu and held OK as a long press, keys a focused control keeps
  (seek bars, sliders), and the pairing page's little server.
- A screen needs no TV code to be usable: every `Pressable` takes focus. Mark where a screen should start with
  `nativeID={TV_FIRST}`, and give anything behind a swipe or drag a long-press menu.
- `ui/tv/TvShell.tsx` replaces the bottom bar and mini player with a navigation rail and keeps pages inside the overscan
  margins; `TvPlayer.tsx` is the player. Pure decisions are in `tv-pure.ts` and `pair-pure.ts`.
- `plugins/with-android-tv.js` adds the leanback launcher entry and banner (`tools/brand/build-tv-banner.ts`).

## Performance rules (both owners)
- Lists: `@shopify/flash-list` v2 only. Rows are memo-cheap, fixed height, no inline object churn.
- Images: `expo-image` with `cachePolicy="memory-disk"`, `recyclingKey`, small `transition`.
- Animations: Reanimated 4 / worklets on UI thread. No JS-thread animation loops.
- Player progress goes through `useProgress` only; nothing else subscribes to time.
- No blocking work at startup; SQLite queries are indexed; server requests paginated.
