# Blednify API contract (v1)

Single source of truth between `apps/server` and `apps/mobile`. Change both sides together.

Base URL: configurable in the app (Settings → Server). Default from `EXPO_PUBLIC_API_URL`.
All JSON. Reads need `Authorization: Bearer <LISTEN_TOKEN>` (`/api/health` is always open and reports `authRequired`); a server without `LISTEN_TOKEN` refuses to start unless it runs with `ALLOW_OPEN_READS=1`, which leaves reads open. `LISTEN_TOKENS="alice:tok1,bob:tok2"` adds more tokens that grant the same read access (names are labels only; `LISTEN_TOKEN` keeps working beside them); each is accepted as a bearer header and by `POST /api/session`, and the admin token is never one of them. Writes (upload/delete/edit/rescan/admin routes, all `POST`/`PATCH`/`DELETE`) require `Authorization: Bearer <ADMIN_TOKEN>` instead; a server without `ADMIN_TOKEN` refuses them with `403` unless it runs with `ALLOW_OPEN_WRITES=1`.

Token guessing: a client (its socket address; for a request from a trusted proxy (`TRUSTED_PROXIES`: in `docker-compose.yml` `dns:tunnel`, the tunnel's container only; bare default `private`) Cloudflare's `CF-Connecting-IP`, else the nearest `X-Forwarded-For` hop that isn't a trusted proxy) that presents 20 *distinct* wrong tokens (bearer or the listen cookie) within 15 minutes gets `429 { error }` with `Retry-After` on every `/api/*` request that carries a credential, the right one included, until the window passes. Repeating the same wrong token (an app with an old token) never locks.

## Types

```ts
type Track = {
  id: string;            // stable: sha1 of relative file path, hex, first 16 chars; uploads never reuse a deleted id
  title: string;
  artist: string;        // the credit as shown, e.g. "Poshlaya Molly, KATERINA" (each artist by its display name); "Unknown Artist" fallback
  album: string;         // "Unknown Album" fallback
  albumId: string;       // sha1(album artist display name + "\u0000" + album), first 16 hex
  artistId: string;      // the credit's first artist (see Artists below)
  durationMs: number;
  trackNumber: number | null;
  discNumber: number | null;
  year: number | null;
  genre: string | null;
  mimeType: string;      // e.g. audio/mpeg, audio/flac, audio/mp4, audio/ogg
  sizeBytes: number;
  bitrate: number | null; // kbps
  hasArtwork: boolean;
  addedAt: string;       // ISO 8601
  codec: string | null;  // as the file reports it: "MPEG 1 Layer 3", "AAC", "FLAC", "PCM", …
  channels: number | null; // audio channel count, when known
  immersive: "atmos" | null; // signalled by the audio bitstream
  sampleRate: number | null;  // Hz
  bitDepth: number | null;    // lossless files only
  lossless: boolean;
  rgTrackGain: number | null;  // ReplayGain tags of the file: gain in dB, peak as a linear ratio (1.0 = full scale); null when the file has none
  rgTrackPeak: number | null;
  rgAlbumGain: number | null;
  rgAlbumPeak: number | null;
  edited: boolean;       // the admin changed title/artist/album on the server (PATCH /api/tracks/:id)
};

type Album = { id: string; title: string; artist: string; artistId: string; year: number | null; trackCount: number; durationMs: number; artworkTrackId: string | null };
type Artist = {
  id: string;            // sha1(display name), first 16 hex
  name: string;          // display name
  aliases: string[];     // other spellings shown as this artist
  merged: boolean;       // other artists were merged into it (POST /api/admin/artists/:id/unmerge undoes it)
  albumCount: number; trackCount: number;   // featured appearances included
  artworkTrackId: string | null;
};
type MergeSuggestion = { a: Artist; b: Artist; score: number };   // score 0..1
type Page<T> = { items: T[]; total: number; limit: number; offset: number };
type ApiError = { error: string };
type LyricLine = { timeMs: number; text: string };   // text "" = instrumental break
type Lyrics = {
  synced: LyricLine[] | null;  // sorted by timeMs; null when only plain text is known
  plain: string | null;        // "\n"-separated
  instrumental: boolean;
  source: "file" | "embedded" | "lrclib" | null;   // null = no lyrics found
  lrc?: string;          // the LRC text, only when it has word times, `v1:`/`v2:` voices or `[bg: …]` rows
  translation?: string;  // LRC text of `song.translation.lrc` or `song.<lang>.lrc` (synced lyrics only)
  romanized?: string;    // LRC text of `song.romaji.lrc`, `song.romanized.lrc` or `song.<lang>-Latn.lrc`
};
```

## Endpoints

| Method | Path | Result |
|---|---|---|
| GET | `/api/health` | `{ ok: true, name: "blednify", version: string, authRequired: boolean, roomsVersion: 1, trackCount?: number }` (count only with a valid token when required) |
| GET | `/api/home-key` | `{ key: string }`: 64 hex characters, the random key behind the home challenge (below). Needs the listen token like every read; open on an open server. |
| POST | `/api/session` | `204` + `Set-Cookie: blednify_listen=…; Path=/api; HttpOnly; SameSite=Strict` (`Secure` behind https). Needs `Authorization: Bearer <LISTEN_TOKEN>`; `401` otherwise. The web app uses it because `<audio>`/`<img>` cannot send headers: every read also accepts this cookie. No-op `204` without `LISTEN_TOKEN`. |
| DELETE | `/api/session` | `204`, clears the cookie |
| POST | `/api/cast-url` | Listen authentication. Issues time-limited media URLs for one track. See Cast below. |
| GET | `/api/cast/:id/:asset` | Signed Cast read of `stream` or `artwork`. Supports `HEAD` and byte ranges. |
| POST | `/api/rooms/ticket` | `{ ticket: string }`. Listen authentication, with a 15-second single-use ticket for a WebSocket upgrade. |
| GET | `/api/rooms/socket` | WebSocket upgrade, subprotocol `blednify-rooms-v1`. See Listen together. |
| GET | `/api/now-playing` | `{ playing: { title, artist, album, durationMs, positionMs } \| null }` for the device whose `X-Status-Key` is sent. The key is the credential: no listen token. See Playing now. |
| PUT | `/api/now-playing` | JSON `{ title, artist, album?, durationMs, positionMs }` with `X-Status-Key` → `204`. Listen authentication. |
| DELETE | `/api/now-playing` | `204`: the device with this `X-Status-Key` paused or stopped. Listen authentication. |
| GET | `/api/folders?folder=&flat=0&limit=100&offset=0` | Page of child folders and tracks with relative paths. See Browse music folders below. |
| GET | `/api/tracks?q=&limit=50&offset=0&sort=added\|title\|artist` | `Page<Track>` (limit max 500) |
| GET | `/api/tracks/gone?ids=a,b,…` | `{ gone: string[]; moved: Record<string, string> }` — the given ids this server deleted (max 500; unknown ids are not "gone"), and old id → current id for files a scan found again under another path (same size, duration and type): moved or renamed, copied in an earlier scan and the original deleted now, or deleted in one scan and put back in a later one. A file moved and retagged in one go (new size, same audio) is paired by duration, type, title and artist instead. Only unambiguous pairs count (one missing id and one candidate per fingerprint). Apps rewrite moved ids in likes/playlists instead of dropping them; moved ids are never in `gone` |
| GET | `/api/tracks/lookup?ids=a,b,…` | `{ items: Track[] }` — current info of the given ids (max 500; unknown ids left out), so the app can refresh its stored copies |
| GET | `/api/tracks/:id` | `Track` |
| GET | `/api/tracks/:id/stream?kbps=` | audio bytes; MUST support `Range` (206), `Accept-Ranges`, `Content-Length`, correct `Content-Type`, `ETag`, `Cache-Control: public, max-age=31536000, immutable` (`private, …` when `LISTEN_TOKEN` is set). Optional `kbps` (any positive integer, snapped down to 96, 160 or 256; non-numbers `400`): when `stereo=1` is supplied with `kbps`, the file is multichannel or lossless, or its bitrate is more than 15% above the snapped target, the server serves an AAC-LC `.m4a` (`audio/mp4`, +faststart, `Range` works) converted once with ffmpeg and cached in `DATA_DIR/transcode/` (least recently used copies evicted above `TRANSCODE_CACHE_MB`, rebuilt when the source file changes; at most `TRANSCODE_JOBS` (2) conversions at once at low priority, up to `TRANSCODE_QUEUE` (32) more waiting, parallel requests for one copy share one job, and a queued job whose requests all hung up is dropped). When stereo conversion is required (multichannel or `stereo=1`) and unavailable, the server returns `503`. Otherwise, with `TRANSCODE=0`, without ffmpeg, when the conversion fails or the queue is full, the original is served (`Cache-Control: private, max-age=60` instead of the immutable header when a conversion was asked for and could not be made, since the same URL converts later). `X-Stream-Quality: original; kbps=<n>` (0 when unknown) or `aac-lc; kbps=<n>` says what came back. A first request at a new quality waits for the conversion. |
| GET | `/api/tracks/:id/lyrics` | `Lyrics` (sidecar `.lrc`/`.txt` → embedded tag → LRCLIB unless `LYRICS_ONLINE=0`); `200` with nulls when none; `Cache-Control: no-cache` + `ETag`, so clients revalidate (`304`) and see lyrics added later |
| GET | `/api/tracks/:id/artwork?size=512` | `image/jpeg\|png` embedded cover (404 if none, or if the cover can't be decoded); long cache (`private` when `LISTEN_TOKEN` is set). Sizes snap to buckets 64/128/256/512/1024 and share one `ETag` per bucket |
| GET | `/api/albums?q=&limit=&offset=` | `Page<Album>` |
| GET | `/api/albums/:id` | `Album & { tracks: Track[] }` (sorted disc, track); an album id from before a merge/rename/edit returns the current album |
| GET | `/api/artists?q=&limit=&offset=` | `Page<Artist>` |
| GET | `/api/artists/:id` | `Artist & { albums: Album[]; tracks: Track[] }`; an old id (another spelling, a whole credit, a name before a merge/rename) returns the current artist, whose `id` differs |
| GET | `/api/search?q=&limit=20` | `{ tracks: Track[]; albums: Album[]; artists: Artist[] }` |
| POST | `/api/tracks` | multipart `file` (one or more) → `{ items: Track[] }` (admin) |
| DELETE | `/api/tracks/:id` | `204` (admin) |
| PATCH | `/api/tracks/:id` | JSON `{ title?, artist?, album? }` → `Track` (admin). Stored on the server; the file keeps its tags and rescans keep the edit. `null`, `""` or the tag's own value restores that field from the file |
| POST | `/api/admin/artists/suggestions` | `{ items: MergeSuggestion[] }` (admin): artists whose names sound alike across scripts/spellings |
| POST | `/api/admin/artists/suggestions/dismiss` | JSON `{ ids: [a, b] }` → `204` (admin): never suggest this pair again |
| POST | `/api/admin/artists/merge` | JSON `{ ids: string[] (2..20), name }` → `Artist & { albums; tracks }` (admin): shows them as one artist (the first id's) named `name` |
| POST | `/api/admin/artists/:id/rename` | JSON `{ name }` → `Artist & { albums; tracks }` (admin); `409` when the name is another artist (merge instead) |
| POST | `/api/admin/artists/:id/unmerge` | `Artist & { albums; tracks }` (admin): undoes every merge into it and its chosen name |
| POST | `/api/admin/check` | `{ ok: true, maxUploadBytes: number, formats: string[], held: number, heldFolders: string[], heldWithCopy: number }` (admin; verifies the token). `held`: songs the last scan kept although their files are missing (see `/api/rescan`), 0 when none; `heldWithCopy`: how many of them would follow an identical copy if confirmed; both kept across server restarts |
| POST | `/api/rescan?confirmRemove=N` | `{ added: number; removed: number; total: number; held?: number; heldFolders?: string[]; heldWithCopy?: number }` (admin). `heldFolders`: the folders the held songs were in (most songs first, at most 5; `""` is the music folder itself). `heldWithCopy` (omitted when 0): held songs that have an identical copy already in the library; confirming moves those onto the copy (likes and playlists keep them) and removes only the rest. A scan removes more than 20 missing songs at once (or every song, when the folder is empty) only when `confirmRemove` is at least their number; otherwise it keeps them and reports `held` (an unmounted drive or folder looks the same). While songs are held, a missing song follows only a file new in that scan, never an identical copy that was already indexed (a backup folder), so an unmounted drive moves nothing. The startup scan never confirms |
| POST | `/api/imports` | JSON `{ url, artist?, album? }` (Spotify playlist/album/track, SoundCloud set/track, YouTube playlist/video) → `202 ImportJob` (admin); `422 { error }` for an unsupported link or a server without yt-dlp/ffmpeg |
| GET | `/api/imports` | `{ items: Omit<ImportJob, "items">[] }` newest first (50) |
| GET | `/api/imports/:id` | `ImportJob` |
| GET | `/api/imports/:id/cover` | `image/jpeg` square cover of the original playlist (404 when `hasCover` is false) |
| POST | `/api/imports/:id/cancel` | `ImportJob` (admin) |
| POST | `/api/imports/:id/retry` | `ImportJob` (admin): re-runs failed songs |
| DELETE | `/api/imports/:id` | `204` (admin): forgets the job; imported songs stay |
| GET | `/api/library` | `{ version, updatedAt, data }` backup of the app's playlists and likes stored under `X-Library-Key` (20–128 chars of `A-Za-z0-9_-`); `404` when none. Reads need the listen token like every read; `Cache-Control: no-store` |
| PUT | `/api/library` | JSON `{ baseVersion: integer >= 0, data: object }` → `{ version, updatedAt }`; `409 { version, updatedAt, data }` (the stored copy) when `baseVersion` is not the stored version; `413` above 8 MiB; `507` when a new key would exceed 500 backups, or a new or growing backup 256 MiB (UTF-8 bytes) in total |
| DELETE | `/api/library` | `204`: forgets the backup for `X-Library-Key` |

A server started with `LIBRARY_BACKUPS=0` (a public demo) answers every `/api/library` call with `403`.

`/api/admin/check` also returns `imports: boolean` (yt-dlp + ffmpeg found).

### Playlist imports

```ts
type ImportJob = {
  id: string;                      // 16 hex
  url: string;
  source: "spotify" | "soundcloud" | "youtube" | null;   // null until resolved
  state: "queued" | "resolving" | "running" | "done" | "failed" | "cancelled";
  name: string | null;             // the original playlist's name
  description: string | null;
  owner: string | null;
  artist: string | null;           // set on import: every song is tagged with this artist
  album: string | null;            // set on import: every song is tagged with this album
  hasCover: boolean;
  warning: string | null;          // e.g. Spotify's 100-song limit without API credentials
  error: string | null;
  total: number; done: number; failed: number;
  createdAt: string; updatedAt: string;
  items: { title: string; artist: string; state: "pending" | "downloading" | "done" | "failed";
           track: Track | null; reused: boolean; error: string | null }[];   // original order
};
```

Jobs run one at a time on the server and survive restarts. Songs land in `MUSIC_DIR/imports/` tagged with the
original's title, artists, album, year, track number and cover. Spotify songs are matched on YouTube Music (title,
artists, duration); SoundCloud/YouTube audio is downloaded directly, except SoundCloud Go+ previews, which are matched
on YouTube Music too. A song imported before (same original) is reused, not downloaded again. Playlists stay on the
phone: the app mirrors a job as a local playlist with the same name, cover and order.

SoundCloud/YouTube titles lose upload noise ("(Official Video)", "(unreleased)", "[snippet]", "prod. X", trailing
#tags); an "Artist - Title" title gives the artist when the source has no music metadata. With `artist` set, every
song gets that artist and an "X - " prefix naming it (any spelling or script) is dropped from titles; a song imported
before gets the artist/album as a server-side edit. Album: `album` when set, else the original's album, else the
SoundCloud set's name (`/sets/` links), else (a lone SoundCloud song) its title, as a single.

### Artists

Artist names that differ only in case, accents, punctuation, spacing or ё/е are one artist automatically
(Пошлая Молли = ПОШЛАЯ МОЛЛИ); its display name is the most used spelling. Other look-alikes (Пошлая Молли /
Poshlaya Molly) are offered by `/api/admin/artists/suggestions` and merged by the admin, who picks the display name.
A credit is split into artists on "feat." / "ft." / "featuring", and on commas when the song was imported, when the
admin typed it, or when one of its parts is an artist on its own elsewhere (so "Tyler, The Creator" stays one artist).
The song shows on every credited artist's page. Merges and renames live in the database; files are never retagged.

Errors: `{ error }` with 4xx/5xx. CORS: every origin, every method above (`Authorization`, `X-Library-Key` and `Range` allowed; `Content-Range`, `ETag` exposed). Outside `/api`, the server serves the web app from `WEB_DIR` (`index.html` and `/sw.js` with `Cache-Control: no-cache`).

### Browse music folders

`GET /api/folders?folder=Artist%2FAlbum&limit=100&offset=0` returns a page of direct children of a music folder. Omit `folder` for the music root. Folder identifiers use slash-separated names relative to the configured music root. Absolute paths and traversal components are rejected.

Each `items` entry is either `{ "kind": "folder", "name": "Disc 1" }` or `{ "kind": "track", "path": "Artist/Album/song.flac", "track": { … } }`. Tracks use the same representation as `GET /api/tracks`. Folders sort before tracks, then both sort by name. The response includes `total`, `limit` (default 100, maximum 500), and `offset`.

Clients importing a playlist can pass `flat=1` to page through tracks recursively with their relative paths.

## Address at home

The mobile app can use a second address for the same server while it is at home. The main address stays the server's
identity; only where requests go changes. A home address may use `https://`, or `http://` for a private, `.local` or
`.lan` host.

### Blednify over http

Plain HTTP can't say who is answering: another network may have a device at the same address. So the app sends its
login there only after a challenge the impostor can't answer.

1. When the address is saved, the app reads `GET /api/home-key` from the main address and keeps the key in the phone's
   secure storage. The key is random, lives in the server's database and is never derived from a token. Every listener
   of a server gets the same key.
2. Before using the home address it calls, without credentials, `GET /.well-known/blednify-home?nonce=<32 to 64
   lowercase hex characters>`.
3. The server answers `{ "proof": "<hex>" }`: HMAC-SHA256, with the key's 32 bytes, over
   `blednify-home-v1|<nonce>|<Host header of the request>`. The app checks it against the host it dialled, so a reverse
   proxy at home must pass `Host` through unchanged.

The challenge answers only callers on a private network: the socket peer and every address in `CF-Connecting-IP` or
`X-Forwarded-For` must be private (403 otherwise), so an answer can't be fetched through the server's public address and
replayed. It allows 120 challenges a minute per client (429 with `Retry-After`).

### Blednify over https

`GET /.well-known/blednify-instance` (no credentials) returns `{ "instanceId": "<32 hex>" }`, random and kept in the
database. The home address must serve the same ID as the main one over a certificate the phone trusts.

### Jellyfin and Subsonic / Navidrome

Jellyfin's ID comes from `/System/Info/Public` and must be the same on both addresses. Subsonic has no public ID; the
app checks that `/rest/ping.view` without credentials answers like a Subsonic server. Neither can prove anything over
`http://`, so the app asks you to confirm such an address and uses it only on Wi-Fi or wired, never on mobile data.

Optionally, to make a Subsonic home address stricter, let your reverse proxy serve
`/.well-known/blednify-instance` on both addresses (`Content-Type: application/json`, no authentication, no redirect)
with the same `{"instanceId":"<32 hex characters>"}`, a different random ID for each library. The app then requires
that ID at home. Forward the same path prefix on both addresses.

## Listen together

Require `roomsVersion === 1` in `GET /api/health`. If absent or different, ask the user to update their server.
Connect to `/api/rooms/socket` over WS/WSS using `blednify-rooms-v1`. Same-origin browsers use the existing listen
cookie. Clients that can set headers may use the bearer credential. For cross-origin browsers or clients without
cookie/header access, request a ticket and offer `ticket.<ticket>` as an additional WebSocket subprotocol. The server
selects only `blednify-rooms-v1`. Never put credentials or tickets in URLs. The server sends ping frames every 15 seconds.

Frames are JSON text. The first membership message is `{type:"create", name}`, `{type:"join", code, name}` or
`{type:"resume", code, resume}`. Room codes have six uppercase hexadecimal characters. Names are optional, up to 40
characters: an empty one (or `Guest`) becomes `Guest`, `Guest 2` and so on within the room.
The server replies `{type:"joined", id, resume}` with a private reconnect credential and then broadcasts
`{type:"state", code, host, everyone, members:[{id,name}], state:{queue:[{id,addedBy}], index, positionMs, at, playing, revision}}`.
`id` in a queue entry is a server track ID. `index` is −1 for an empty queue. `at` is Unix milliseconds at the playback
anchor. A playing transport change has an anchor about 1.1 seconds in the future so clients can preload. Sample the
clock with `{type:"ping",sent}` and `{type:"pong",sent,now}`; estimate offset from the lowest round trip.

Commands carry the last seen `revision`, except ping and leave. Stale commands yield an error and the current snapshot.

- `transport` takes `index`, `positionMs`, and `playing`.
- `edit` takes `queue`, `index`, and `playing`. A queue element is a previous queue index (preserving the original
  attribution) or a server track ID (attributed to the sender). A new current entry starts at zero. An initial edit
  may include `positionMs` to seed a room from current playback. An edit that preserves the current entry preserves
  its playback anchor.
- `finish` takes no additional fields and advances the host's queue at the end of a song. A server timer advances past the scheduled end if the host cannot report it.
- `permission` takes `everyone` (boolean), default true. `kick` takes a member `id`. Both require the host.
- `leave` ends membership immediately. A disconnected host hands over to the longest-present connected member.
  A dropped client may resume for five minutes, and an empty room expires after five minutes. A server restart clears
  all rooms. A removed member or a failed resume gets `{type:"ended",message}`.

Invalid commands get `{type:"error",message}`. Limits are 64 rooms, 16 members per room including reconnect reservations,
100 queue entries, 256 sockets, 8 KiB per client frame and four messages per second with a burst of 24.

## Playing now

Lets a program on your computer show what your phone plays (`tools/discord`). The app sends nothing until you turn the
setting on; then it makes a random status key (`X-Status-Key`, 32–64 characters of `A-Za-z0-9_-`) and sends the song when it starts,
resumes or is sought. The server keeps the last song of up to 64 keys in memory, never in the database or the log, and
drops one 20 seconds after the song should have ended. An unknown key answers `{ playing: null }`, like a paused device.

## Cast media URLs

Send `POST /api/cast-url` with JSON `{ "id": "<track id>" }` and the usual listen credentials.
The response is `{ stream, artwork, contentType, expires }`. The paths are relative to the configured
server base. Artwork is null for songs without a cover. Expiry is Unix time in seconds, four hours
after issuance. Restarting the server also invalidates outstanding URLs.

The receiver sends GET or HEAD with no credentials. Send the returned paths and query parameters
unchanged. The grant covers only the named song and its cover. It cannot authorize other library
reads or writes. Responses have CORS headers and `Cache-Control: private, no-store`.
The stream supports byte ranges for original files and converted AAC-LC stereo MP4.
Issuance returns 415 when conversion is required and disabled. A failed conversion returns 503.
