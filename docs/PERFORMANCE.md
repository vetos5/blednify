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
