<h1 align="center">
  <img src="docs/press/bled/banner.png" width="820" alt="Blednify: your music, your server, no ads">
</h1>

<p align="center">
  <b>A polished, ad-free player for the music you actually own.</b><br>
  Your files on your server, a fast app on your phone. No accounts, no tracking.
</p>

<p align="center">
  <a href="https://blednify-demo.vetos.site">Try the demo</a> ·
  <a href="https://github.com/vetos5/blednify/releases/latest">Android APK</a> ·
  <a href="#run-the-server">Run the server</a> ·
  <a href="https://vetos5.github.io/blednify/">Blednify website</a>
</p>

<p align="center">
  Follow Bled: <a href="https://www.instagram.com/blednify/">Instagram</a> ·
  <a href="https://x.com/blednify">X</a> ·
  <a href="https://mastodon.social/@blednify">Mastodon</a>
</p>

<p align="center">
  <img src="docs/press/home.png" width="200" alt="Home">
  <img src="docs/press/player.png" width="200" alt="Now playing">
  <img src="docs/press/lyrics.png" width="200" alt="Synced lyrics">
  <img src="docs/press/album.png" width="200" alt="Album">
</p>
<p align="center"><img src="docs/press/desktop.png" width="820" alt="Desktop browser"></p>

<p align="center">
  <img src="docs/press/bled/lighter.gif" width="240" alt="Bled, the Blednify mascot, settling in with her music">
  <img src="docs/press/bled/sky.gif" width="240" alt="Bled on the balcony at night">
  <img src="docs/press/bled/mad.gif" width="240" alt="Bled after seeing an ad">
</p>

## What you get

- **Stream or download** from a server that indexes a folder of your audio files (mp3, flac, m4a, aac, ogg,
  opus, wav). One `docker compose up -d`, a SQLite index, nothing else to run.
- **Synced lyrics** that follow the song (tap a line to jump there), from `.lrc` files next to your songs,
  embedded tags, or [LRCLIB](https://lrclib.net).
- **Android Auto** (albums, artists, playlists and search with covers), gapless playback, background audio with
  lock-screen controls and a Like heart in the notification and the car, a queue with drag reorder, likes,
  playlists, instant search, a sleep timer, Library sort and filter.
- **Offline downloads**, for albums and playlists or automatically for your liked songs (it always leaves 1 GB
  of storage free).
- **Streaming quality**: Original, or 256 / 160 / 96 kbps AAC, set separately for Wi-Fi and mobile data (and for
  downloads, on every server; Navidrome and Jellyfin convert a download to MP3 so it skips like any file), so lossless libraries don't eat your data plan. The server converts with ffmpeg once and caches the
  result; Navidrome and Jellyfin convert on their side, as the song plays. Skipping ahead in a converted song works on every
  server: a Blednify server and the Android app's Jellyfin HLS streams seek natively, and on Navidrome and Codetta the app asks the server
  to start the stream at that second (`timeOffset`; checked on Navidrome 0.65 and Codetta 0.22), which takes a moment to buffer. Another Subsonic
  server, or Jellyfin on the iPhone or in the browser, can't start a converted stream part-way: the app ignores the seek and says
  so (Original and downloads always seek), which is why mobile data defaults to Original there (and to Normal on a Blednify server, Navidrome and Codetta, where skipping ahead works).
- **Volume normalisation** with ReplayGain tags (Off, Song, Album or Auto), so loud masters and quiet records play
  at the same level, with a Loudness setting (Quiet, Standard, Loud) for how loud.
- **Navidrome, Codetta and Jellyfin**: use the app with a server you already run; plays, likes and playlists stay in sync with it.
- **Family**: several listen tokens on one server (`LISTEN_TOKENS`), one per person, each with their own backup of
  playlists and likes.
- **Made for you mixes** ("On repeat", "Forgotten favorites"), built on the phone from your own plays, so they
  appear after a few days of listening.
- **iPhone without the App Store**: the server hosts the app as a web app. Open it in Safari, add it to the
  home screen, and it plays with the screen locked.
- **Encore**, your year in music: top songs, artists and listening habits as an animated story. Computed on
  the phone; the backup on your server is encrypted with a key the server never sees.
- **ListenBrainz scrobbling**, if you want it: connect your account in Settings and your plays go to
  [ListenBrainz](https://listenbrainz.org), queued while you're offline. Off by default.
- **Your own import**: songs from the phone stay on the phone unless you upload them in Admin mode.
- **Playlist import** (Admin mode): paste a Spotify, SoundCloud or YouTube playlist link and the server downloads
  the songs with `yt-dlp`. Downloading from those services may break their terms: it is for music you may keep,
  and `IMPORTS=0` turns it off.
- Themes you can make yourself: a color picker with a live preview of the whole app, your saved themes under
  *My themes*, a text code to share one, and an optional backdrop (stars, night sky, glow, metal). Eight themes are built in,
  two of them brushed metal and LCDs like the players of the 2000s. Plus four navigation styles and thirteen launcher icons.

## Is it for you?

Blednify is one server and one app, designed together. It's for you if you have a folder of music and want the
shortest path from that folder to a phone app that feels like the big streaming apps.

**Already on Navidrome or Jellyfin?** Keep your server. The app also connects to Navidrome and other Subsonic servers
(including [Codetta](https://github.com/gavndev/codetta), checked against 0.22: use its **app password**, not its sign-in
password; its mixes show up as server playlists), and to Jellyfin: on the first screen tap **Use Navidrome** or **Use Jellyfin** (or choose the server type at the top of
Settings → Server) and sign in with your username and password. You get the player, lyrics, offline downloads, Android
Auto, Encore, plays reported to the server, likes synced with its stars or favourites, and the server's playlists
(read-only on Jellyfin). Only music libraries are shown on Jellyfin. Library backups, sharing links and Admin mode
need a Blednify server.

**No server yet?** The app opens with a welcome screen: **Import music** plays files from the phone without any
server, **Try the demo** connects to the public read-only demo (Creative Commons music, no token), and **Connect Blednify
server** takes your own address.

Privacy is the default, not a setting: the app has no analytics, the server keeps no play history, and the
only things that leave your server are optional lyrics lookups (artist, title, album, duration) to LRCLIB.
ListenBrainz scrobbling is off until you paste your own token in Settings; then the app sends what you play
(artist, title, album, duration and when) to your ListenBrainz account, and nowhere else.

Credentials (your server token, a Navidrome or Jellyfin login token, your ListenBrainz token) are kept on the phone only.
Two trade-offs to know: the app allows plain `http://` so a server on your home network works, and the app warns
in Settings when you point it at a public address over http. And the Subsonic and Jellyfin protocols put their login token in
every stream and cover URL, so use https for a Navidrome or Jellyfin server that is reachable from the internet. Those
URLs are built when needed and live only in memory: your liked songs, playlists, downloads, recent searches and Android
Auto's saved library keep no login in them (an older version's saved copies are cleaned on update).
On Android those credentials are kept in the Android Keystore (the server token, admin token, Navidrome or Jellyfin login token
and ListenBrainz token). On update from a version that kept them as plain text, they are moved there at the first start
and the app then compacts its settings file once, overwriting the free space in it, so the old plain copies are gone
from the file, not only marked deleted (flash wear-levelling is beyond an app's reach; Android encrypts the storage
at rest). Android Auto keeps one more copy of the server login (a Blednify token, or a Navidrome or Jellyfin login) so the
car can load covers while the app is not running; that copy is sealed with its own Keystore key, not stored as plain text
(v0.2.0 stored it as plain text and rewrites it sealed on the first start of this version). If the Keystore ever
refuses a write the app keeps that value in its private storage instead of signing you out, and Android backups
are off, so nothing leaves the phone. The web app has no Keystore and keeps them in the browser's local storage.
The library backup key is not secret-stored: it is your recovery key and is shown in Settings.

## Install

- **Android** (arm64, Android 7+): the APK is on the [Releases page](https://github.com/vetos5/blednify/releases/latest).
  To get updates automatically, add `https://github.com/vetos5/blednify` to
  [Obtainium](https://github.com/ImranR98/Obtainium). The release notes are in [CHANGELOG.md](CHANGELOG.md).
- **iPhone**: open your server's https address in Safari, see [iPhone: the web app](#iphone-the-web-app).
- **Server**: [Docker](#run-the-server), image `ghcr.io/vetos5/blednify-server`.

## How it's built

One person designs it, tests it on their own phone and uses it every day. Most of the code is written with
AI coding agents (Claude Code), and that's said here up front so you can judge it. Every push runs
typechecks, lint and the test suites in CI; the server has its own tests for auth, streaming, uploads and
the library backup. Secure defaults: the server won't start without a listen token unless you explicitly open
it, writes need a separate admin token, and token guessing is rate-limited. The last full QA pass is in
[docs/qa](docs/qa/2026-11-14-qa-review.md).

## Repository

```
apps/server/            Bun + Hono + SQLite (FTS5) music server, Dockerfile, docker-compose.yml
apps/mobile/            Expo SDK 58 app (expo-router, expo-audio, expo-sqlite, MMKV, FlashList, Reanimated)
docs/API.md             server <-> app contract (v1), the single source of truth for both sides
docs/MOBILE_ARCH.md     mobile module contract: core/ui ownership, the @/core API, routes, performance rules
.github/workflows/      CI: checks, release APK, server Docker image
```

## Run the server

With Docker (a compose file builds or pulls the image, nothing else to install):

```sh
git clone https://github.com/vetos5/blednify && cd blednify/apps/server
cp .env.example .env              # set LISTEN_TOKEN and ADMIN_TOKEN: openssl rand -base64 32
mkdir -p music && sudo chown 1000:1000 music    # or mount your own folder, see docker-compose.yml
docker compose up -d
curl http://localhost:8787/api/health           # {"ok":true,"name":"blednify",...}
```

By default the port is published on `127.0.0.1` only. For a phone on your Wi-Fi, set `BIND=0.0.0.0` in `.env`
(the app then connects to `http://<server LAN address>:8787`). To reach it from outside the house with https
(needed for the iPhone web app), add a Cloudflare Tunnel: put `CLOUDFLARE_TUNNEL_TOKEN` and
`COMPOSE_PROFILES=tunnel` in `.env`. Without Docker:

```sh
cd apps/server
bun install
MUSIC_DIR=~/Music LISTEN_TOKEN=<secret> ADMIN_TOKEN=<other-secret> bun start   # http://0.0.0.0:8787
```

### Family / several listeners

One library, one token per person: set `LISTEN_TOKENS="alice:<token>,bob:<token>"` in `.env` (names are only labels;
generate each token with `openssl rand -base64 32`). Every listed token reads the whole library, next to
`LISTEN_TOKEN` if you keep it, so you can hand out a token and later drop just that one. Each person's playlists,
likes and stats backup stay their own: the app stores them under a secret key it makes for itself. Uploads, deletes
and rescans still need the one `ADMIN_TOKEN`, which a listener's token can't be. The server won't start with an empty
name or token, a name or token listed twice, or a token equal to `ADMIN_TOKEN`.

The server rescans the music folder every 10 minutes (`SCAN_INTERVAL_MIN`, `0` turns it off), so files you copy
in appear on their own. Environment variables, indexing, search, streaming and upload behaviour are documented in
[`apps/server/README.md`](apps/server/README.md).

## Run the app

```sh
cd apps/mobile
bun install
bunx expo run:android        # development build on a device or emulator (Expo Go is not supported)
```

In the app tap **Connect Blednify server** on the welcome screen (or open **Settings → Server**), enter the server address
(for example `192.168.1.10:8787`; `http://` is added if missing) and your listen token, and tap **Test**. To bake in a default, set `EXPO_PUBLIC_API_URL` at build time.
More in [`apps/mobile/README.md`](apps/mobile/README.md).

## iPhone: the web app

No App Store or developer account needed: the server also hosts the app as a web app. Each release has a
`blednify-web.zip`; unzip it into the `web` folder next to the compose file (`WEB_DIR`, mounted as `./web`):

```sh
cd apps/server
curl -L https://github.com/vetos5/blednify/releases/latest/download/blednify-web.zip -o web.zip
unzip -o web.zip -d web
```

From a clone you can also build it yourself: `tools/web/deploy.sh apps/server/web`.

On the iPhone open the server's https address in **Safari**, enter the access token in **Settings**, then
**Share → Add to Home Screen**. It opens full screen with its own icon, keeps playing with the screen locked,
and shows lock-screen / Control Center controls. It streams only: importing files from the phone, offline
downloads, uploads and Android Auto stay in the Android app. Volume normalisation, Loudness and the sleep timer's
fade work for songs of the Blednify server that hosts the app (Safari ignores a web page's volume, so the app sets
the level through Web Audio; so far tried only in Chrome posing as an iPhone, not on a real one); songs from a Navidrome or Jellyfin on another address play at full level. iOS needs https for this (the Cloudflare tunnel
provides it) and iOS 17 or later.

## CI and downloads

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on every push and pull request:

| Job | What it does |
|---|---|
| Server · typecheck + test | `bun run typecheck`, `bun run lint`, `bun test` in `apps/server` |
| Mobile · typecheck + lint + doctor | `tsc --noEmit`, `expo lint`, `expo-doctor` in `apps/mobile` |
| Android · release APK | `expo prebuild` + `gradlew assembleRelease` (arm64-v8a). A `v0.2.0` tag builds version `0.2.0` with version code `200999` (`M*10^7 + m*10^5 + patch*10^3 + 999`), and the release notes are that version's CHANGELOG.md section. Other builds are `0.2.0-dev.<run>` with code `200000 + run`: always below the release of the same version, so a CI-artifact install can still update to it. After tagging, bump `version` and `versionCode` in `apps/mobile/app.json` (and the changelog filename in `fastlane/`) to the next release |
| Web · bundle | on a `v*` tag, attaches `blednify-web.zip` to the release |
| Server · Docker image | pushes `ghcr.io/<owner>/blednify-server:latest` and `:<sha>` (main and `v*` tags) |

Where the APK appears:

- **Every run:** the workflow run's **Artifacts** section, `blednify-apk`
  (`blednify-<run>-<sha>.apk`).
- **Pushes to `main`:** the rolling pre-release **`latest`** on the Releases page, replaced on each push.
  Install `blednify-latest.apk` from there.
- **Tags `v*`:** a regular GitHub Release with the APK and `blednify-web.zip` attached.

Optional repository settings:

- Variable `BLEDNIFY_API_URL`: default server URL baked into CI builds.
- Secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`:
  sign the release APK with your key. Without them the APK is signed with the template's public debug key, which
  is fine for sideloading but not for store distribution.

## Support

Blednify is free, with no paid tier. If it replaced a subscription for you, donations keep it going
([QR codes on the site](https://vetos5.github.io/blednify/#support)). Send only on the network named:

| Coin | Network | Address |
| --- | --- | --- |
| USDT | TRON (TRC-20) | `TNbr3MT2Lbkc4nWYxNzvguHJ3g7dfZMyBR` |
| Bitcoin | BTC | `bc1qvy8jgk4zuqdllydstw7hvymqz475d9ljdjger6` |
| EVM | HyperEVM | `0x8675120Ac8344e320dA62f7AfF897897456D1131` |

A star, a bug report or a post about Blednify helps just as much.

## License

[AGPL-3.0](LICENSE). The demo server plays music under Creative Commons licenses, credited in
[docs/demo/CREDITS.md](docs/demo/CREDITS.md).
