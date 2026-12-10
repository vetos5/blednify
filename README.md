<p align="center">
  <img src="apps/mobile/assets/brand/blednify-mark.svg" width="72" height="72" alt="">
</p>

<h1 align="center">Blednify</h1>

<p align="center">
  <b>A Spotify-grade player for the music you actually own.</b><br>
  Your files on your server, a fast app on your phone. No ads, no accounts, no tracking.
</p>

<p align="center">
  <a href="https://blednify-demo.vetos.site">Try the demo</a> ·
  <a href="https://github.com/vetos5/blednify/releases/latest">Android APK</a> ·
  <a href="#run-the-server">Run the server</a> ·
  <a href="https://vetos5.github.io/blednify">Website</a>
</p>

<p align="center">
  <img src="docs/press/home.png" width="200" alt="Home">
  <img src="docs/press/player.png" width="200" alt="Now playing">
  <img src="docs/press/lyrics.png" width="200" alt="Synced lyrics">
  <img src="docs/press/album.png" width="200" alt="Album">
</p>
<p align="center"><img src="docs/press/desktop.png" width="820" alt="Desktop browser"></p>

## What you get

- **Stream or download** from a server that indexes a folder of your audio files (mp3, flac, m4a, aac, ogg,
  opus, wav). One `docker compose up -d`, a SQLite index, nothing else to run.
- **Synced lyrics** that follow the song (tap a line to jump there), from `.lrc` files next to your songs,
  embedded tags, or [LRCLIB](https://lrclib.net).
- **Android Auto**, gapless playback, background audio with lock-screen controls, a queue with drag reorder,
  likes, playlists, instant search, offline downloads.
- **iPhone without the App Store**: the server hosts the app as a web app. Open it in Safari, add it to the
  home screen, and it plays with the screen locked.
- **Encore**, your year in music: top songs, artists and listening habits as an animated story. Computed on
  the phone; the backup on your server is encrypted with a key the server never sees.
- **ListenBrainz scrobbling**, if you want it: connect your account in Settings and your plays go to
  [ListenBrainz](https://listenbrainz.org), queued while you're offline. Off by default.
- **Your own import**: songs from the phone stay on the phone unless you upload them in Admin mode.
- Themes, a custom accent color, three navigation styles and twelve launcher icons.

## Is it for you?

Blednify is one server and one app, designed together. It's for you if you have a folder of music and want the
shortest path from that folder to a phone app that feels like the big streaming apps.

**Already on Navidrome?** Keep your server. The app also connects to Navidrome and other Subsonic servers: in
Settings, tap "Using Navidrome or another Subsonic server?" and sign in with your username and password. You get
the player, lyrics, offline downloads, Android Auto and Encore. Library backups, sharing links and Admin mode need
a Blednify server. Jellyfin has its own API and isn't supported.

Privacy is the default, not a setting: the app has no analytics, the server keeps no play history, and the
only things that leave your server are optional lyrics lookups (artist, title, album, duration) to LRCLIB.
ListenBrainz scrobbling is off until you paste your own token in Settings; then the app sends what you play
(artist, title, album, duration and when) to your ListenBrainz account, and nowhere else.

## Install

- **Android**: the APK is on the [Releases page](https://github.com/vetos5/blednify/releases/latest). To get
  updates automatically, add `https://github.com/vetos5/blednify` to
  [Obtainium](https://github.com/ImranR98/Obtainium).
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

```sh
cd apps/server
bun install
MUSIC_DIR=~/Music LISTEN_TOKEN=<secret> ADMIN_TOKEN=<other-secret> bun start   # http://0.0.0.0:8787
```

Or with Docker: `docker compose up -d` in `apps/server` (mounts `./music`). Environment variables, indexing,
search, streaming and upload behaviour are documented in [`apps/server/README.md`](apps/server/README.md).

Quick check: `curl http://localhost:8787/api/health`.

## Run the app

```sh
cd apps/mobile
bun install
bunx expo run:android        # development build on a device or emulator (Expo Go is not supported)
```

In the app open **Settings → Server**, enter the server address (for example `192.168.1.10:8787`; `http://` is
added if missing) and tap **Test**. To bake in a default, set `EXPO_PUBLIC_API_URL` at build time.
More in [`apps/mobile/README.md`](apps/mobile/README.md).

## iPhone: the web app

No App Store or developer account needed: the server also hosts the app as a web app. Build it into the
folder the server serves (`WEB_DIR`, mounted as `./web` by the compose file):

```sh
tools/web/deploy.sh apps/server/web      # or the web/ folder next to your own compose file
```

On the iPhone open the server's https address in **Safari**, enter the access token in **Settings**, then
**Share → Add to Home Screen**. It opens full screen with its own icon, keeps playing with the screen locked,
and shows lock-screen / Control Center controls. It streams only: importing files from the phone, offline
downloads, uploads and Android Auto stay in the Android app. iOS needs https for this (the Cloudflare tunnel
provides it) and iOS 17 or later.

## CI and downloads

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on every push and pull request:

| Job | What it does |
|---|---|
| Server · typecheck + test | `bun run typecheck`, `bun test` in `apps/server` |
| Mobile · typecheck + lint + doctor | `tsc --noEmit`, `expo lint`, `expo-doctor` in `apps/mobile` |
| Android · release APK | `expo prebuild` + `gradlew assembleRelease` (arm64-v8a), version code = run number |
| Server · Docker image | pushes `ghcr.io/<owner>/blednify-server:latest` and `:<sha>` (main and `v*` tags) |

Where the APK appears:

- **Every run:** the workflow run's **Artifacts** section, `blednify-apk`
  (`blednify-<run>-<sha>.apk`).
- **Pushes to `main`:** the rolling pre-release **`latest`** on the Releases page, replaced on each push.
  Install `blednify-latest.apk` from there.
- **Tags `v*`:** a regular GitHub Release with the APK attached.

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
