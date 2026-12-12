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

## If a step fails

- **"nothing is playing"** (memory step): the script taps where the first song row should be, at `TAP_Y_PCT` percent
  of the screen height (default 33). Open Library → Songs by hand and set `TAP_Y_PCT` to where the first row is.
- **Jank step shows 0 frames**: the app did not come to the front or the list was empty. Check the server is
  reachable from the device and that `blednify://library?filter=songs` opens the Songs list.
- **No `TotalTime`**: `am start -W` could not start the launcher activity; check `adb shell cmd package
  resolve-activity --brief -c android.intent.category.LAUNCHER pro.vetos.blednify`.

## Results

Record the numbers with the build they were measured on, so a regression is visible later.

| Build | Device | Library | Cold start (median) | Janky frames | PSS after 10 min |
|---|---|---|---|---|---|
| | | | | | |
