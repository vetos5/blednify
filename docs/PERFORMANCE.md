# Performance numbers

`tools/perf/measure.sh` measures three things on an Android device or the emulator, over `adb`. It only force-stops
the app and sends input; it never clears data.

| What | How | Goal |
|---|---|---|
| Cold start | `am start -W` after a force-stop, 10 runs (one warm-up discarded), median | under 1.5 s |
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

Settings are environment variables, listed at the top of the script (`RUNS`, `SCROLLS`, `PLAY_MIN`, `LABEL`,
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

