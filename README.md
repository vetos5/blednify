<h1 align="center">
  <picture>
    <source media="(max-width: 600px)" srcset="docs/readme/hero-m.svg">
    <img src="docs/readme/hero.svg" width="100%" alt="Blednify: your music, your server, nothing else. A free, open-source, self-hosted music player: no ads, no accounts, no tracking.">
  </picture>
</h1>

<p align="center">
  <a href="https://blednify-demo.vetos.site"><img src="docs/readme/btn-demo.webp" height="58" alt="Try the live demo"></a>
  <a href="https://github.com/vetos5/blednify/releases/latest"><img src="docs/readme/btn-apk.webp" height="58" alt="Android APK"></a>
  <a href="#run-the-server"><img src="docs/readme/btn-server.webp" height="58" alt="Run the server"></a>
  <a href="https://vetos5.github.io/blednify/"><img src="docs/readme/btn-site.webp" height="58" alt="Website"></a>
</p>

<p align="center">
  <b>A polished, ad-free player for the music you actually own.</b><br>
  Your files on your server, a fast app on your phone. No accounts, no tracking.
</p>

<p align="center">
  <a href="https://github.com/vetos5/blednify/releases/latest"><img src="https://img.shields.io/github/v/release/vetos5/blednify?style=flat-square&labelColor=16121A&color=FF4F8B" alt="Latest release"></a>
  <a href="https://github.com/vetos5/blednify/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/vetos5/blednify/ci.yml?branch=main&label=CI&style=flat-square&labelColor=16121A" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/vetos5/blednify?style=flat-square&labelColor=16121A&color=FF4F8B" alt="Licence: AGPL-3.0"></a>
</p>

<p align="center">
  <a href="#what-you-get">What you get</a> ·
  <a href="#install">Install</a> ·
  <a href="#run-the-server">Server</a> ·
  <a href="#iphone-the-web-app">iPhone</a> ·
  <a href="#is-it-for-you">Navidrome and Jellyfin</a> ·
  <a href="#privacy-and-credentials">Privacy</a> ·
  <a href="#ci-and-downloads">CI</a> ·
  <a href="#support">Support</a><br>
  Follow Bled: <a href="https://www.instagram.com/blednify/">Instagram</a> ·
  <a href="https://x.com/blednify">X</a> ·
  <a href="https://mastodon.social/@blednify">Mastodon</a>
</p>

<picture>
  <source media="(max-width: 600px)" srcset="docs/readme/s1-m.webp">
  <img src="docs/readme/s1.webp" width="100%" alt="01. What it does (everything i missed in the big apps, minus the rent)">
</picture>

<p align="center">
  <img src="docs/readme/card-lyrics.webp" width="270" alt="Synced lyrics: lines follow the song, tap one to jump. From .lrc files, embedded tags or LRCLIB.">
  <img src="docs/readme/card-auto.webp" width="270" alt="Android Auto: albums, artists, playlists and search on the car screen, with covers and a Like heart.">
  <img src="docs/readme/card-iphone.webp" width="270" alt="iPhone, no App Store: the server hosts the app as a web app. Add it to the home screen; it plays with the screen locked.">
  <img src="docs/readme/card-offline.webp" width="270" alt="Offline downloads: albums and playlists for the plane, or every liked song automatically.">
  <img src="docs/readme/card-servers.webp" width="270" alt="Bring your server: already run Navidrome, Codetta or Jellyfin? Sign in; plays, likes and playlists stay in sync.">
  <img src="docs/readme/card-encore.webp" width="270" alt="Encore, privately: your year in music as an animated story, computed on the phone. The backup is encrypted; your server has no key.">
</p>

<img src="docs/readme/screens.webp" width="100%" alt="Blednify on a phone (Home, synced lyrics) and in a desktop browser (an album)">

## What you get

### Listening

- **Stream or download** from a server that indexes a folder of your audio files (mp3, flac, m4a, aac, ogg,
  opus, wav). One `docker compose up -d`, a SQLite index, nothing else to run.
- **Synced lyrics** that follow the song (tap a line to jump there), from `.lrc` files next to your songs,
  embedded tags, or [LRCLIB](https://lrclib.net). Word by word when the file has word times, with translations, and
  picked lines can be shared as a picture.
- **Android Auto** (albums, artists, playlists and search with covers), gapless playback, background audio with
  lock-screen controls and a Like heart in the notification and the car, a queue with drag reorder, likes,
  playlists, instant search, a sleep timer, Library sort and filter.
- **Offline downloads**, for albums and playlists or automatically for your liked songs (it always leaves 1 GB
  of storage free).
- **Streaming quality**: Original, or 256 / 160 / 96 kbps AAC, set separately for Wi-Fi, mobile data and downloads, so
  lossless libraries don't eat your data plan. The server converts with ffmpeg once and caches the result.
- **Volume normalisation** with ReplayGain tags (Off, Song, Album or Auto), so loud masters and quiet records play
  at the same level, with a Loudness setting (Quiet, Standard, Loud) for how loud.
- **Made for you mixes** ("On repeat", "Forgotten favorites"), built on the phone from your own plays, so they
  appear after a few days of listening.
- **Encore**, your year in music: top songs, artists and listening habits as an animated story. Computed on
  the phone; the backup on your server is encrypted with a key the server never sees.

<details>
<summary><b>Converted streams on Navidrome, Codetta and Jellyfin</b>: what converts where, and when you can skip ahead</summary>

- Navidrome and Jellyfin convert on their side, as the song plays, and convert a download to MP3 so it skips like any file.
- Skipping ahead in a converted song:

  | Server | Skipping ahead |
  |---|---|
  | Blednify | native |
  | Jellyfin, Android app | native (HLS) |
  | Navidrome, Codetta | the app asks the server to start the stream at that second (`timeOffset`; checked on Navidrome 0.65 and Codetta 0.22), which takes a moment to buffer |
  | Another Subsonic server; Jellyfin on the iPhone or in the browser | can't start part-way: the app ignores the seek and says so |

- Original and downloads always seek.
- That is why mobile data defaults to Original on the servers in the last row, and to Normal on a Blednify server,
  Navidrome and Codetta.

</details>

### Servers, people, imports

- **Navidrome, Codetta and Jellyfin**: use the app with a server you already run; plays, likes and playlists stay in sync with it.
- **Family**: several listen tokens on one server (`LISTEN_TOKENS`), one per person, each with their own backup of
  playlists and likes.
- **iPhone without the App Store**: the server hosts the app as a web app. Open it in Safari, add it to the
  home screen, and it plays with the screen locked.
- **Discord status**, if you want it: a [small program on your computer](tools/discord/README.md) shows what your phone plays.
  The app never needs your Discord login. Off by default.
- **ListenBrainz scrobbling**, if you want it: connect your account in Settings and your plays go to
  [ListenBrainz](https://listenbrainz.org), queued while you're offline. Off by default.
- **Your own import**: songs from the phone stay on the phone unless you upload them in Admin mode.
- **Playlist import** (Admin mode): paste a Spotify, SoundCloud or YouTube playlist link and the server downloads
  the songs with `yt-dlp`. Downloading from those services may break their terms: it is for music you may keep,
  and `IMPORTS=0` turns it off.

<picture>
  <source media="(max-width: 600px)" srcset="docs/readme/s2-m.webp">
  <img src="docs/readme/s2.webp" width="100%" alt="02. Make it yours (it doesn't have to look like my room)">
</picture>

<p align="center">
  <img src="docs/readme/look-bled.webp" width="162" alt="The Bled theme, with tiny Bled sitting on the mini player">
  <img src="docs/readme/look-light.webp" width="162" alt="Library in the Daylight theme">
  <img src="docs/readme/look-silver.webp" width="162" alt="The player in Silver 2000s: brushed metal and a blue LCD">
  <img src="docs/readme/look-graphite.webp" width="162" alt="Albums in Graphite 2000s with the Deck navigation">
  <img src="docs/readme/look-iphone.webp" width="162" alt="Library on an iPhone with the Liquid Glass tab bar">
</p>

## Themes and navigation

- **Your own theme**: a color picker with a live preview of the whole app, saved under *My themes*, with a text code to
  share it and an optional backdrop (stars, night sky, glow, metal).
- **Eight built-in themes**, two of them brushed metal and LCDs like the players of the 2000s.
- **Four navigation styles** (Classic, Floating, Expressive, Deck) and thirteen launcher icons.

<picture>
  <source media="(max-width: 600px)" srcset="docs/readme/s3-m.webp">
  <img src="docs/readme/s3.webp" width="100%" alt="03. Up in two minutes (that's it. really.)">
</picture>

## Install

- **Android** (arm64, Android 7+): the APK is on the [Releases page](https://github.com/vetos5/blednify/releases/latest).
  To get updates automatically, add `https://github.com/vetos5/blednify` to
  [Obtainium](https://github.com/ImranR98/Obtainium). The release notes are in [CHANGELOG.md](CHANGELOG.md).
- **iPhone**: open your server's https address in Safari, see [iPhone: the web app](#iphone-the-web-app).
- **Server**: [Docker](#run-the-server), image `ghcr.io/vetos5/blednify-server`.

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

<picture>
  <source media="(max-width: 600px)" srcset="docs/readme/s4-m.webp">
  <img src="docs/readme/s4.webp" width="100%" alt="04. The honest part (a diary page i didn't tear out)">
</picture>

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

## Privacy and credentials

Privacy is the default, not a setting: the app has no analytics and the server keeps no play history.

| What leaves your server or phone | When | Where to |
|---|---|---|
| Artist, title, album, duration | optional lyrics lookups | LRCLIB |
| IP address, request for the shared metadata index and, on a local match, the TTML filename (identifies the song, including the next song when prefetched). No title, artist or audio. | Optional [AMLL TTML DB](https://github.com/amll-dev/amll-ttml-db) word timings, off by default in Settings → Playback. The app checks the file first, then AMLL, then LRCLIB. Requires online lyrics and, for Blednify songs, a server supporting file-only lookup with online lyrics enabled. | GitHub (raw.githubusercontent.com) |
| Artist, title, album, duration and when you played it | off until you paste your own ListenBrainz token in Settings | your ListenBrainz account, and nowhere else |
| Artist, title and position of the current song | off until you turn on Discord status and run its program on your computer | Discord |

Credentials (your server token, a Navidrome or Jellyfin login token, your ListenBrainz token) are kept on the phone only;
on Android, in the Android Keystore. Two trade-offs to know:

- **Plain `http://` is allowed**, so a server on your home network works. The app warns in Settings when you point it at a
  public address over http.
- **The Subsonic and Jellyfin protocols put their login token in every stream and cover URL**, so use https for a
  Navidrome or Jellyfin server that is reachable from the internet.

<details>
<summary><b>Where each credential lives</b>: Keystore, Android Auto, updates, the web app</summary>

- **Stream and cover URLs** are built when needed and live only in memory: your liked songs, playlists, downloads, recent
  searches and Android Auto's saved library keep no login in them (an older version's saved copies are cleaned on update).
- **Android Keystore** holds the server token, admin token, Navidrome or Jellyfin login token and ListenBrainz token.
  If the Keystore ever refuses a write, the app keeps that value in its private storage instead of signing you out.
  Android backups are off, so nothing leaves the phone.
- **Updating from a version that kept them as plain text**: they are moved to the Keystore at the first start, and the app
  then compacts its settings file once, overwriting the free space in it, so the old plain copies are gone from the file,
  not only marked deleted (flash wear-levelling is beyond an app's reach; Android encrypts the storage at rest).
- **Android Auto** keeps one more copy of the server login (a Blednify token, or a Navidrome or Jellyfin login) so the car
  can load covers while the app is not running. That copy is sealed with its own Keystore key, not stored as plain text
  (v0.2.0 stored it as plain text; this version rewrites it sealed on its first start).
- **The web app** has no Keystore and keeps credentials in the browser's local storage.
- **The library backup key** is not secret-stored: it is your recovery key and is shown in Settings.

</details>

## How it's built

One person designs it, tests it on their own phone and uses it every day. Most of the code is written with
AI coding agents (Claude Code), and that's said here up front so you can judge it. Every push runs
typechecks, lint and the test suites in CI; the server has its own tests for auth, streaming, uploads and
the library backup. Secure defaults: the server won't start without a listen token unless you explicitly open
it, writes need a separate admin token, and token guessing is rate-limited. The last full QA pass is in
[docs/qa](docs/qa/2026-11-14-qa-review.md).

<picture>
  <source media="(max-width: 600px)" srcset="docs/readme/s5-m.webp">
  <img src="docs/readme/s5.webp" width="100%" alt="05. The boring part (someone has to write it down)">
</picture>

## Repository

```
apps/server/            Bun + Hono + SQLite (FTS5) music server, Dockerfile, docker-compose.yml
apps/mobile/            Expo SDK 58 app (expo-router, expo-audio, expo-sqlite, MMKV, FlashList, Reanimated)
docs/API.md             server <-> app contract (v1), the single source of truth for both sides
docs/MOBILE_ARCH.md     mobile module contract: core/ui ownership, the @/core API, routes, performance rules
tools/readme/           the pictures on this page: art.html and its build script
.github/workflows/      CI: checks, release APK, server Docker image
```

## Run the app

```sh
cd apps/mobile
bun install
bunx expo run:android        # development build on a device or emulator (Expo Go is not supported)
```

In the app tap **Connect Blednify server** on the welcome screen (or open **Settings → Server**), enter the server address
(for example `192.168.1.10:8787`; `http://` is added if missing) and your listen token, and tap **Test**. To bake in a default, set `EXPO_PUBLIC_API_URL` at build time.
More in [`apps/mobile/README.md`](apps/mobile/README.md).

## CI and downloads

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on every push and pull request:

| Job | What it does |
|---|---|
| Server · typecheck + test | `bun run typecheck`, `bun run lint`, `bun test` in `apps/server` |
| Mobile · typecheck + lint + doctor | `tsc --noEmit`, `expo lint`, `expo-doctor` in `apps/mobile` |
| Android · release APK | `expo prebuild` + `gradlew assembleRelease` (arm64-v8a); versions are below |
| Web · bundle | on a `v*` tag, attaches `blednify-web.zip` to the release |
| Server · Docker image | pushes `ghcr.io/<owner>/blednify-server:latest` and `:<sha>` (main and `v*` tags) |

How the APK is versioned:

- A `v0.2.0` tag builds version `0.2.0` with version code `200999` (`M*10^7 + m*10^5 + patch*10^3 + 999`), and the release notes are that version's CHANGELOG.md section.
- Other builds are `0.2.0-dev.<run>` with code `200000 + run`: always below the release of the same version, so a CI-artifact install can still update to it.
- After tagging, bump `version` and `versionCode` in `apps/mobile/app.json` (and the changelog filename in `fastlane/`) to the next release.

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

<picture>
  <source media="(max-width: 600px)" srcset="docs/readme/s6-m.webp">
  <img src="docs/readme/s6.webp" width="100%" alt="06. Support Blednify (keep the receipt. it looks nice.)">
</picture>

## Support

<p align="center"><img src="docs/readme/receipt.webp" width="380" alt="Receipt no. 0001: music player, android app, iphone web app, synced lyrics, ads, tracking, subscription, 0.00 each. Total $0.00, paid with your own files."></p>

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

<picture>
  <source media="(max-width: 600px)" srcset="docs/readme/foot-m.svg">
  <img src="docs/readme/foot.svg" width="100%" alt="Blednify, AGPL-3.0, made in Ukraine, between blackouts. Bled is asleep: zzz... five more minutes.">
</picture>
