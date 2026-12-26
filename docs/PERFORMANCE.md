# Performance numbers

`tools/perf/measure.sh` measures three things on an Android device or the emulator, over `adb`. It only force-stops
the app and sends input; it never clears data.

| What | How | Goal |
|---|---|---|
| Cold start | `am start -W` after a force-stop, 10 runs (one warm-up discarded), median | under 1.5 s |
| Time to content | same start, then the app's `[perf]` log marks (`STEPS=ttc`), 5 runs, median | no goal yet |
| Scroll jank | `dumpsys gfxinfo` frame stats while swiping through Library → Songs | under 5% janky frames |
| Memory | `dumpsys meminfo` (PSS and RSS) every minute while a song plays for 10 minutes | no growth over the run |

"Cold start" is the time to the first frame of the launched activity (Android's `TotalTime`), not until the home
screen's content has loaded.

## Run it

Use a release build (`assembleRelease`; a debug or dev-client build is much slower), with the app already connected
to a server that has music.

```sh
tools/perf/measure.sh                         # all three steps, results in perf-out/<time>-<label>/
STEPS=cold tools/perf/measure.sh              # one step: cold, jank or mem (comma list)
LABEL=2000-songs STEPS=jank tools/perf/measure.sh
PLAY_MIN=1 STEPS=mem tools/perf/measure.sh    # quick check that the playback part works
```

On the legion emulator, run it from legion (where `adb` lives):

```sh
ADB=~/Android/Sdk/platform-tools/adb ANDROID_SERIAL=emulator-5554 tools/perf/measure.sh
```

Settings are environment variables, listed at the top of the script (`RUNS`, `TTC_RUNS`, `SCROLLS`, `PLAY_MIN`, `LABEL`,
`TAP_Y_PCT`, `OUT`, `PKG`). It prints a summary and writes `summary.txt`, the raw cold-start times, the `gfxinfo`
and `meminfo` dumps and a per-minute `meminfo.csv` to the output folder.

## A 15-minute run on a real phone

This is what fills the "real device" gap in the results below. It needs an Android phone with USB debugging, a USB
cable and a computer with `adb` and this repo. It never clears the app's data.

1. **Install** the release APK (the CI artifact, or `blednify-latest.apk` from the GitHub release), open it once, and
   connect it to a server with music (your own is fine; the run only reads). Turn the screen timeout off or leave the
   phone plugged in: the script keeps it awake while it runs.
2. **Plug it in**, `adb devices` shows it. Set `ANDROID_SERIAL` if more than one device is listed.
3. **Find the first song row.** Open Library → Songs, look at the screen, and work out how far down the first row is as
   a percentage of the screen height (about 29 to 33 on most phones). That is `TAP_Y_PCT`.
4. **Run it** (about 15 minutes: 1 for the cold starts, 1 for the scroll, 10 for the memory soak, a few for set-up):

   ```sh
   LABEL=my-phone TAP_Y_PCT=30 tools/perf/measure.sh
   ```

   Leave the phone alone while it runs; it taps and swipes by itself.
5. **Send back** the whole `perf-out/<time>-my-phone/` folder (it is a few text files), plus the phone model, its Android
   version and how many songs the library has. The numbers that fill the empty cells are in `summary.txt`: cold-start
   median, janky-frame percentage, PSS after 10 minutes.

Two things only a person can judge, worth a line each in your report: does the app feel quick to open and to scroll,
and does a song keep playing with the screen off for the whole run (the script does not turn the screen off).

For the image-cache question (see "Image cache and the soak growth" below), run it a second time from a build made with
the flag set and compare `meminfo-start.txt` / `meminfo-after-playback.txt`.

## Two library sizes

Scrolling cost depends on the list length, so measure a small and a large library. Point the app at a staging
server (not your own) with a music folder of about 220 songs, run `LABEL=221-songs STEPS=jank`, then add songs until
there are about 2000 and run it again with `LABEL=2000-songs`. Filler songs are enough: the server indexes
whatever audio files are in `MUSIC_DIR`, and a rescan (`POST /api/rescan`, or wait for the periodic one) picks them up.

Taking the filler songs out again needs one more step: delete the folders and a rescan only reports `held` (the
server keeps more than 20 missing songs at once, in case a drive is unmounted). Repeat it with
`POST /api/rescan?confirmRemove=<held>` (admin token), using the `held` number the first rescan returned (1848 in the
r6 run); an app open on Home dropped back to the real count within 17 s.

## If a step fails

- **"nothing is playing"** (memory step): the script taps where the first song row should be, at `TAP_Y_PCT` percent
  of the screen height (default 33). Open Library → Songs by hand and set `TAP_Y_PCT` to where the first row is.
  The 30-minute soak in the results below ran with `TAP_Y_PCT=29` on the emulator. The right value depends on the
  device and the Library header, so look at a screenshot of Library → Songs before a long run.
- **Jank step shows 0 frames**: the app did not come to the front or the list was empty. Check the server is
  reachable from the device and that `blednify://library?filter=songs` opens the Songs list.
- **No `TotalTime`**: `am start -W` could not start the launcher activity; check `adb shell cmd package
  resolve-activity --brief -c android.intent.category.LAUNCHER pro.vetos.blednify`.

## Results

Record the numbers with the build they were measured on, so a regression is visible later.

**Every row below is an emulator measured under ARM translation, not a phone.** The Android 16 `Blednify_Pixel` AVD on
the legion PC is x86_64 and runs the arm64 release APK through a translation layer, with software graphics, so
absolute times are slower than on a real device and the frame stats say nothing about GPU load. Use them to compare
builds on the same setup. No real-device numbers have been recorded yet.

| Build | Device | Library | Cold start (median) | Janky frames | PSS after 10 min |
|---|---|---|---|---|---|
| r6, `9e78c11` (0.2.1-dev.122, arm64 release) | emulator, ARM translation | 221 songs | 1990 ms (20 runs) | 0.7% (measured on the r4 build, not repeated) | 323 MB |
| r6, `9e78c11` | emulator, ARM translation | 2069 songs | | 0.85% and 1.22% (two runs, about 580 frames each) | |
| *(pending)* | real arm64 phone, see "A 15-minute run on a real phone" | | | | |
| r5a, `5e8919d` (versionCode 201118, arm64 release) | emulator, ARM translation | 221 songs | 2087 ms (20 runs) | | |

- **Cold start.** Ten runs per APK, twice, interleaved r6 / r5a / r6 / r5a, after forcing the speed-profile compile.
  The pooled medians are 1990 ms (r6) and 2087 ms (r5a) but the two run sets flipped (r5a 2094 then 1990 ms; r6 1992
  then 1990 ms), so the 97 ms gap is within noise: there is no measurable gain from starting backups, pruning and
  sync 1.5 s after the library index is ready, and no regression. `am start -W` ends at the first frame and cannot
  see that deferral; any benefit would be less jank in the first seconds, which was not measured.
- **The 1.5 s cold-start goal is not met on the emulator** (about 2 s, the same as r4's 1980 ms). Whether a phone
  meets it is open: the real-device numbers are still pending.
- **Jank.** 221 songs: 0.7% janky frames. 2069 songs (221 plus 1848 hard-linked copies of the demo tracks): 0.85% and
  1.22%, frame times p50 26 to 27 ms, p95 32 ms, p99 46 to 57 ms. Both are well under the 5% goal; a long list
  costs little extra.
- **Soak, 30 minutes of playback, 221 songs.** PSS 296 MB at minute 1, 323 at 10, 356 at 20, a peak of 365 at minute 26
  to 27 and 359 at minute 30 (RSS 514 MB). It grew about 3.3 MB per minute for the first 20 minutes, then flattened
  (about 1 MB per minute over minutes 21 to 30, and falling at the end, with swings of about 10 MB from garbage
  collection). The growth is the native heap (+35 MB, 57 to 92) and anonymous memory (+33 MB); the Java heap stayed
  flat (+2.5 MB, 23 to 25 MB). It plateaus after about 20 minutes, so this is cache warm-up rather than a straight-line
  leak, but it is one library on one emulator for 30 minutes: the "no growth over the run" goal in the table at the
  top is therefore not met for a 10-minute run (296 to 323 MB), only for the plateau after it.

## Image cache and the soak growth

The r6 soak grew the native heap by 35 MB and anonymous memory by 33 MB over 30 minutes while the Java heap stayed flat.
What the code does with covers, read from the installed expo-image 58.0.18 and the app:

- Every cover (`Artwork`, `PlaylistArtwork`, the blurred backdrops) uses `cachePolicy="memory-disk"`. Glide, which expo-image
  uses on Android, keeps the decoded bitmaps in a memory cache whose size it chooses itself (about two screens of pixels, plus
  a bitmap pool) and trims on low memory. expo-image sets none of this and offers no option for it: there is no prop, no config
  plugin setting and no JS call that bounds the cache (`Image.clearMemoryCache()` only empties it). Bounding it would need a
  native patch, which the project avoids. So the memory cache is already bounded by Glide, and a plateau rather than a
  straight line is what a bounded cache looks like.
- On Android, decoded bitmaps live in the native heap, so a warmed-up image cache is one candidate for the native growth;
  the Hermes heap (JS objects, the query cache, the library index) also lives in the native heap and is the other one. The
  r6 numbers cannot tell them apart. This is not attributed yet.
- Until round 7b native kept the original cover URL for every slot (the web asks the server's resize buckets): a 48 pt row
  thumbnail downloaded and decoded the full original, subsampled by Glide, and the disk cache held originals. Since 7b
  native asks the buckets too (next section).
- Moving list rows to `cachePolicy="disk"` is supported but was not made the default: an un-cached row would load
  asynchronously and fade its cover in again every time it is recycled while scrolling, which is a visible change and a
  possible jank cost, and it would not lower the cache's cap. That needs a phone to judge.

### Round 7 soak: the growth is not the cover bytes

The r7 device pass ran the same 30-minute soak on the r6b build (originals) and the r7 build (sized covers), same flow,
same emulator: PSS 289/333/358/364 MB vs 291/334/359/366 MB at minutes 1/10/20/30, native heap +37.2 MB on both,
anonymous memory +32.4 vs +33.1 MB. Sized covers changed neither the slope nor the plateau, so the growth is not decoded
cover pixels; the Hermes heap and native allocations outside Glide remain the suspects. What sized covers do save is
download size and decode work per cover (not measured against r6b). Jank was unchanged (0.7 to 1.4 % janky frames on
Songs and the Albums grid, three runs each).

### Sized covers are the default on native (round 7b)

Native now asks the Blednify server's resize buckets (`?size=64|128|256|512|1024`, the smallest bucket at or above
`ceil(points × PixelRatio)`) like the web. A 48 pt row at 3x is 144 px and loads the 256 bucket (a few KB instead of a
multi-megapixel original); a 56 pt row at 3x the same; a 170 pt card at 3x (510 px) the 512 bucket; the player's artwork
(about 340 pt, 1026 px at 3x) the largest bucket, 1024. The logic is in `core/cover-size.ts` and tested in
`test/cover-size.test.ts` (it also checks the bucket list against `apps/server/src/artwork.ts`).

What is sized and what is not:

| Cover | Native |
|---|---|
| Blednify server cover (`/api/tracks/<id>/artwork`) in a slot with a size | resize bucket |
| Cover filling its cell (album/artist grids, playlist mosaic) | measured after layout, then a bucket (it used to load the original) |
| Local file, imported song, downloaded song's saved cover (`file://`, `content://`) | unchanged |
| Subsonic/Navidrome cover | unchanged on native (the web sizes it); a candidate for a follow-up once measured |
| Blurred backdrops (player, lyrics, album headers) | unchanged: still the original on native |
| Android Auto covers | unchanged: `core/auto-tree.ts` already asked for `?size=256`, and `AutoArtProvider` downloads exactly the URL JS publishes |
| Lock-screen artwork | unchanged (`core/player/lock-art.ts` downloads its own 512 copy) |

Offline: expo-image's disk cache is keyed by URL, so covers cached before this update sit under the original URL and the
sized URL is a miss. If the sized load fails the cover component retries the original once (native only), so covers seen
before the update still show offline; covers seen after it are cached sized. Downloaded songs use their saved file as
before.

To turn it off, build with `EXPO_PUBLIC_NATIVE_SIZED_COVERS=0` (also `false` or `off`): every native slot loads the original
again, as before 7b. Any other value, or the variable unset, is on.

One build-time flag remains off by default and changes nothing then:

| Flag (set when the bundle is built) | Effect |
|---|---|
| `EXPO_PUBLIC_ROW_THUMB_CACHE=disk` | covers up to 64 pt wide (list rows) skip the memory cache; larger ones keep it |

### What the device re-soak must check

Build three arm64 release APKs from the same commit: plain (sized covers on, the default), `EXPO_PUBLIC_NATIVE_SIZED_COVERS=0`
(the pre-7b behaviour, the baseline for this comparison), and `EXPO_PUBLIC_ROW_THUMB_CACHE=disk`. For each, on the same
library and the same device (the emulator now, a phone when you have one), run
`PLAY_MIN=30 STEPS=mem TAP_Y_PCT=<first song row> tools/perf/measure.sh`; it saves `meminfo-start.txt` and
`meminfo-after-playback.txt` with the category rows.

1. PSS at minute 30 and the slope over minutes 1 to 20, against the plain build (r6: 359 MB, 3.3 MB per minute).
2. The categories at the start and end: Native Heap, Graphics, Java Heap and the App Summary "Unknown" row. If Native Heap
   growth shrinks with a variant, images were part of it; if all three grow the same, the growth is not the image cache
   (likely Hermes or caches in JS), and the flags can be deleted.
3. Janky frames on Library → Songs with `LABEL=<variant> STEPS=jank` for the `disk` build: it must stay under 5% and not
   rise clearly above the plain build's, and look at the rows by eye while scrolling for covers fading in again.
4. Sized covers (the default build against `=0`): compare the Native Heap and Graphics rows and the PSS plateau; the
   download size of a first scroll through Library → Songs on a cold disk cache (`adb shell dumpsys netstats` or the server's
   access log: far fewer bytes expected); covers sharp on rows, album grids, the playlist mosaic, Home rails, the player and
   Android Auto; covers of downloaded songs still show with the server stopped, and so do covers seen before updating
   (the retry of the original). Judge sharpness by eye on a 3x phone at 48 pt rows and the player.
5. Keep a behaviour only if it lowers the plateau or the jank without a visible regression; if sized covers do not move
   Native Heap, the growth is not the images: say so here and keep them anyway for the bytes and decode work they save,
   or build with `=0`. Remove `EXPO_PUBLIC_ROW_THUMB_CACHE` if it does not help.

## Round 8: cold start

Status: **measured on the emulator (r8 device pass, CI APKs r7 92bd02e vs r8 9a61243); no real phone yet.** The
"expected" notes below were written before the pass; the measured result is under "Measured" at the end of this section.

**What `TotalTime` ends on.** expo-splash-screen's `SplashScreenManager.registerOnActivity` installs a pre-draw listener
that refuses the activity's first draw until the splash is hidden (the React `CONTENT_APPEARED` marker, or expo-router
hiding it once the first route has rendered). So `TotalTime` is not "the splash": it includes native start-up, evaluating
every module the entry needs, and the first render of the root layout, the tabs and Home. JS work before the first render
moves `TotalTime`; JS work after it (queries, the library index, background sync) moves only time to content.

What the start path was doing, from reading the code:

| Place | Finding |
|---|---|
| Native (`MainApplication`, config plugins, `expo-audio` patch) | Nothing synchronous added by this repo: the plugins only edit the manifest (Auto service, art provider, icon aliases), `AutoArtProvider.onCreate` returns `true`, the playback service and `AutoLibrary` start on first play or first publish (5 s after start). The remaining native start-up is stock React Native / Expo (SoLoader, Hermes, about 25 Expo modules, Reanimated's UI runtime), which under ARM translation is most of the 2 s and is not something this repo can shorten. No change made. |
| Module evaluation | Expo turns Metro's `inlineRequires` off, so everything behind the `@/core` barrel (engine, downloads, imports, lyrics, admin, mixes, Subsonic and ListenBrainz sync) ran before the first render. |
| Keystore | `secrets.migrateAll()` and then the settings store read the credentials again: up to eight decrypts on the JS thread before the first screen. |
| `startCore` (first effect) | Parsed and resolved the whole saved queue, then did it again after the library index loaded. |

What changed, and which metric it should move:

1. **Inline requires** (`metro.config.js`; `BLEDNIFY_INLINE_REQUIRES=0` at bundle time turns it off). A module now runs where it
   is first used. `index.ts` imports the engine for its side effect so the mini player's saved song is still restored before the
   first screen. Measured on the web production bundle (same module graph, different platform files), Home rendered:
   **1827 modules initialised before, 1198 after** (`/player` 1743 vs 1095, `/settings` 1748 vs 1144); same text on screen,
   same console errors (none new). On the emulator this did not change `TotalTime` (see "Measured" below): module top
   levels were a small share of start-up, and the modules Home needs still run.
2. **Credential reads are remembered** (`core/secret-store.ts` `cache`, on only in `core/secrets.ts`). Not measurable on its own: a few
   milliseconds per decrypt saved on `TotalTime`; more on a phone with a hardware Keystore than on the emulator.
3. **The saved queue is read once**, after the library index (`core/startup.ts`). The work leaves the first effect,
   which can only help time to content, and mostly for large queues; no change was visible on the emulator.
4. **Marks.** The app logs `[perf] js-start`, `bundle-evaluated`, `root-layout` and `home-content` (milliseconds since
   `js-start`) to logcat, and `STEPS=ttc tools/perf/measure.sh` reports each as milliseconds after the activity START plus
   `TotalTime`. `home-content` is Home's welcome card or its first songs; on a phone with only local songs the welcome card
   can show for a moment first and set the mark early.

Why these are the only changes: background work was already deferred in r6 (1.5 s after the library index), Skia and Wrapped load only
from their route, covers and the queue were already lazy, and the native side has nothing of ours on the start path.
A baseline profile would help a phone's start-up, but React Native 0.88 ships none and generating one needs a device run.

**Risks to check on the device.** Inline requires reorder module evaluation: look for a missing mini-player song on launch,
Reanimated worklets (Home scroll, pressables), the Android Auto headless start (first browse now loads its modules on
demand), and `[perf]` lines present in logcat. If anything is off, rebuild with `BLEDNIFY_INLINE_REQUIRES=0` to compare.

### Memory: where the 70 MB could be (code reading only)

Nothing below was measured; the r7 soak only showed it is not decoded cover pixels (native heap +37 MB, anonymous +33 MB,
Java heap flat). Holders, with what bounds them:

| Holder | What the code shows | Bounded? |
|---|---|---|
| Hermes heap (JS objects, query cache, library index) | `queryClient` keeps results 30 min after the last use (`core/query-client.ts` `gcTime`), `libIndex` holds every like and download. A 221-song library is far too small for 70 MB. The heap lives in anonymous memory and grows in steps with garbage. | By Hermes' own growth policy; not configurable from the app (it needs the generated `MainApplication`). |
| React Native image cache | Glide's memory cache and bitmap pool; sized covers did not change the slope (r7). | By Glide. |
| MMKV | `blednify` (settings, queue JSON) and `blednify-lyrics` (pruned every 50 writes, `core/lyrics.ts` `pruneCache`) are memory-mapped files, counted in PSS as file-backed pages. | Small; lyrics are pruned. |
| expo-audio / ExoPlayer | One long-lived playlist (`engine.ts` header); Media3 buffers up to about 50 s or 13 MB per player in 64 KB segments, and 250 ms status events cross the bridge as garbage. | By ExoPlayer's load control. |
| SQLite | `core/db.ts` sets only WAL, foreign keys and `synchronous`; SQLite's default page cache is about 2 MB per connection and memory mapping is off, so there is no missing cap to add. | Yes, by default. |
| Skia | Loads only when Wrapped opens (`RNSkiaModule` is not eager; the effect cache in `stats/fx/effects.ts` is per effect). Not on the soak path. | n/a |
| Small module-level maps | `lock-art.ts` keeps at most 60 files; `subsonic.ts` `coverBySong` and `auto.ts` `listCache` are unbounded but hold strings or lists for a few hundred items. | No, and too small to matter. |

No unbounded structure big enough to explain 70 MB turned up, so no cap was added. The next device soak saves
`meminfo-a-start.txt` / `meminfo-a-end.txt` (every mapping) and `showmap-*.txt` on a rooted device or the emulator; whichever mapping
grew (a `libhermes` or `[anon:...]` region for the JS heap, `libc_malloc` for native allocations) names the holder.

### Measured (r8 device pass, emulator under ARM translation)

- **Cold start did not move.** Median `TotalTime` over 20 interleaved runs: r7 1946.5 ms (IQR 100), r8 1942.0 ms (IQR 44).
  The difference is noise; the 1.5 s goal is still not met on the emulator.
- **Why: half of it is before JS.** r8's marks (median of 5, ms after the activity START): `js-start` 1054,
  `bundle-evaluated` 1055, `root-layout` 1427, `home-content` 1595, `TotalTime` 1985. About 1050 ms is stock native
  start-up (SoLoader, Hermes, Expo modules) translated from arm64, which a real arm64 phone runs natively; module evaluation
  is now about 1 ms; the first render of the root layout and Home takes about 540 ms, and the last ~390 ms is the native
  first draw after the splash is released. The real-phone run in the procedure above is what tells whether 1.5 s is met.
- **Nothing broke.** Saved song on launch, playback, notification controls and Like, downloads and import, Reanimated and
  Skia, Settings, lyrics, Stats, admin, offline with the server stopped, and the Android Auto headless start (10-45 ms
  with a snapshot, as r7) all passed; app warnings and errors in logcat were identical to r7. Inline requires stay on.
- **Memory is the JS heap and native malloc, not covers.** 30-min soak PSS at minutes 1/10/20/30: r8 293/322/347/354 MB
  vs r7 291/334/359/366. The growth from start to end of the soak is the Hermes heap (`[anon:hades-segment]`, about +31 MB)
  and the native malloc heap (`[anon:scudo:primary]`, about +33 MB, plus 3 MB secondary); code, `.so` mappings and
  graphics stayed flat. Which native library allocates the malloc growth needs a heap profiler (heapprofd), not showmap.
  This is not yet a proven plateau: PSS still rose about 0.7 MB a minute between minutes 20 and 30, and the soak cannot
  tell garbage Hermes has not collected yet from objects the app keeps.
- **Jank** is unchanged: Songs 1.0-1.2%, Albums 0.4-0.9% (r7 0.7-1.4%).

## Android Library scroll, 2026-12-26

Blednify_Pixel on Legion, x86_64 release, 1080 × 2400, SwiftShader, 226 staging songs, Tiny Bled on, Fewer effects
off. Open Library → Songs, play 13 Beaches, wait for playback, reset gfxinfo, fling from (540,1700) to (540,700)
eight times with a 600 ms pause and then eight times back, and read gfxinfo. Check the same song is still playing.
Each row is one run. The host had other work, so use these to prioritize profiling and repeat on hardware before
drawing battery or frame-rate conclusions. Earlier runs with a different gesture driver aren't comparable.

| Build and navigation | p50 | p90 | Janky frames |
|---|---:|---:|---:|
| d46b9ae Expressive | 81 ms | 113 ms | 338 / 385 (87.79%) |
| ad9e99f Expressive | 69 ms | 89 ms | 359 / 419 (85.68%) |
| ad9e99f Classic | 31 ms | 40 ms | 64 / 736 (8.70%) |
| Expressive with blur suspended during scroll | 36 ms | 57 ms | 205 / 623 (32.91%) |

The last change keeps the existing glass layout and switches the backing to a stronger tint while a song list
moves. The blur returns after 200 ms without a scroll event. All runs still missed the 5% jank goal here.
The first optimization removed periodic paused audio ticks, but the 10-second paused Library CPU samples
(15% and 17% of a core for the first two rows) showed no clear CPU saving.
