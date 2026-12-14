#!/usr/bin/env bash
# Performance numbers for a Blednify build on an Android device or emulator, over adb:
#
#   cold    cold start: `am start -W` after a force-stop, RUNS times (first launch discarded), median/min/max in ms
#   ttc     time to content: the same start, then the `[perf]` marks the app logs (js-start, bundle-evaluated,
#           root-layout, home-content; see apps/mobile/src/core/perf-mark.ts), as ms after the activity START, TTC_RUNS times
#   jank    frame stats from `dumpsys gfxinfo` while scrolling Library -> Songs
#   mem     PSS/RSS from `dumpsys meminfo` while a song plays for PLAY_MIN minutes
#
#   tools/perf/measure.sh                       # all three, on the one connected device
#   STEPS=cold tools/perf/measure.sh            # just cold start (about a minute)
#   LABEL=2000-songs STEPS=jank tools/perf/measure.sh
#   PLAY_MIN=1 STEPS=mem tools/perf/measure.sh  # quick check of the playback part
#
# On the legion emulator (run from legion, where adb lives):
#   ADB=~/Android/Sdk/platform-tools/adb ANDROID_SERIAL=emulator-5554 tools/perf/measure.sh
#
# Settings (environment): ADB (adb binary), ANDROID_SERIAL (device, as for adb itself), PKG, RUNS (cold starts, default
# 10), SCROLLS (swipes, default 30), PLAY_MIN (minutes of playback, default 10), LABEL (names the library in the output,
# e.g. 221-songs), TAP_Y_PCT (where the first song row is, % of screen height, default 33), OUT (output folder),
# TTC_RUNS (time-to-content starts, default 5), STEPS (comma list of cold,ttc,jank,mem; default all). The app must be installed and pointed at a server with music;
# the script never clears data, it only force-stops the app and sends input. See docs/PERFORMANCE.md.
set -euo pipefail

ADB=${ADB:-adb}
PKG=${PKG:-pro.vetos.blednify}
RUNS=${RUNS:-10}
TTC_RUNS=${TTC_RUNS:-5}
SCROLLS=${SCROLLS:-30}
PLAY_MIN=${PLAY_MIN:-10}
LABEL=${LABEL:-library}
TAP_Y_PCT=${TAP_Y_PCT:-33}
STEPS=${STEPS:-cold,ttc,jank,mem}
OUT=${OUT:-perf-out/$(date +%Y%m%d-%H%M%S)-$LABEL}
SONGS_LINK="blednify://library?filter=songs"

mkdir -p "$OUT"
SUMMARY="$OUT/summary.txt"

# adb shell with the carriage returns Android adds stripped.
dev() { "$ADB" shell "$@" | tr -d '\r'; }
say() { printf '%s\n' "$*" | tee -a "$SUMMARY"; }
has_step() { case ",$STEPS," in *",$1,"*) return 0 ;; *) return 1 ;; esac; }

# Median of the numbers on stdin (mean of the two middle ones for an even count).
median() { sort -n | awk '{ v[NR] = $1 } END { if (NR == 0) exit 1; print (NR % 2 ? v[(NR + 1) / 2] : (v[NR / 2] + v[NR / 2 + 1]) / 2) }'; }

"$ADB" get-state > /dev/null || { echo "no device: start the emulator or plug a phone in (adb devices)" >&2; exit 1; }
case "$(dev pm path "$PKG")" in package:*) ;; *) echo "$PKG is not installed" >&2; exit 1 ;; esac

STAYON_WAS=$(dev settings get global stay_on_while_plugged_in || echo 0)
case "$STAYON_WAS" in null | "") STAYON_WAS=0 ;; esac
cleanup() {
  dev settings put global stay_on_while_plugged_in "$STAYON_WAS" > /dev/null 2>&1 || true
  dev am force-stop "$PKG" > /dev/null 2>&1 || true
}
trap cleanup EXIT

# Awake and unlocked, and kept awake while plugged in (emulators always are).
dev settings put global stay_on_while_plugged_in 7 > /dev/null
dev input keyevent KEYCODE_WAKEUP > /dev/null
dev wm dismiss-keyguard > /dev/null 2>&1 || true

SIZE=$(dev wm size | grep -o '[0-9]*x[0-9]*' | tail -1)
W=${SIZE%x*}
H=${SIZE#*x}

: > "$SUMMARY"
say "Blednify perf: $(dev getprop ro.product.model) / Android $(dev getprop ro.build.version.release) / ${W}x${H}"
say "app: $PKG $(dev dumpsys package "$PKG" | grep -m1 versionName= | tr -d ' ') ($(dev dumpsys package "$PKG" | grep -m1 -o 'versionCode=[0-9]*'))"
say "library: $LABEL  ·  $(date '+%Y-%m-%d %H:%M')"

# The launcher component (an activity alias when a launcher icon variant is picked).
COMPONENT=$(dev cmd package resolve-activity --brief -c android.intent.category.LAUNCHER "$PKG" | tail -1)
case "$COMPONENT" in */*) ;; *) echo "cannot find the launcher activity of $PKG (got '$COMPONENT')" >&2; exit 1 ;; esac

# One cold start: milliseconds until the first frame of the launched activity, from `am start -W`.
cold_start_ms() {
  dev am force-stop "$PKG" > /dev/null
  sleep 3
  dev am start -W -n "$COMPONENT" | sed -n 's/^TotalTime: *//p'
}

if has_step cold; then
  say ""
  say "== Cold start ($RUNS runs after one discarded warm-up) =="
  cold_start_ms > /dev/null
  : > "$OUT/cold-start-ms.txt"
  for i in $(seq 1 "$RUNS"); do
    ms=$(cold_start_ms)
    if [ -z "$ms" ]; then echo "run $i: no TotalTime from am start -W" >&2; exit 1; fi
    echo "$ms" >> "$OUT/cold-start-ms.txt"
    echo "  run $i: $ms ms"
  done
  MED=$(median < "$OUT/cold-start-ms.txt")
  say "cold start: ${MED} ms median of $RUNS (min $(sort -n "$OUT/cold-start-ms.txt" | head -1), max $(sort -n "$OUT/cold-start-ms.txt" | tail -1)); goal under 1500 ms"
fi

# Milliseconds from the activity START line to each `[perf]` mark, from a `logcat -d -v epoch` dump on stdin:
# one "name ms" line per mark. START is the first "START u0" line that names the package.
ttc_marks() {
  awk -v pkg="$PKG" '
    index($0, "START u0") && index($0, pkg) && !start { start = $1 + 0 }
    match($0, /\[perf\] [a-z-]+ \+[0-9]+ms/) {
      split(substr($0, RSTART + 7, RLENGTH - 7), f, " ")
      if (!(f[1] in at)) at[f[1]] = $1 + 0
    }
    END { if (!start) exit 1; for (n in at) printf "%s %d\n", n, (at[n] - start) * 1000 }'
}

if has_step ttc; then
  say ""
  say "== Time to content ($TTC_RUNS runs; ms after the activity START, from the app's [perf] log lines) =="
  : > "$OUT/ttc-raw.txt"
  for i in $(seq 1 "$TTC_RUNS"); do
    dev am force-stop "$PKG" > /dev/null
    dev logcat -b all -c > /dev/null 2>&1 || true
    sleep 3
    total=$(dev am start -W -n "$COMPONENT" | sed -n 's/^TotalTime: *//p')
    sleep 8
    dev logcat -b all -d -v epoch > "$OUT/logcat-ttc-$i.txt" 2>&1 || true
    ttc_marks < "$OUT/logcat-ttc-$i.txt" | { echo "total $total"; cat; } > "$OUT/ttc-$i.txt" || true
    sed "s/^/run $i /" "$OUT/ttc-$i.txt" >> "$OUT/ttc-raw.txt"
    echo "  run $i: $(tr '\n' ' ' < "$OUT/ttc-$i.txt")"
  done
  for mark in total js-start bundle-evaluated root-layout home-content; do
    vals=$(awk -v m="$mark" '$3 == m { print $4 }' "$OUT/ttc-raw.txt")
    if [ -n "$vals" ]; then
      say "$mark: $(printf '%s\n' "$vals" | median) ms median of $(printf '%s\n' "$vals" | wc -l) (TotalTime for 'total', the others after the START line)"
    else
      say "$mark: no log line (is this build older than round 8, or is the START line missing from logcat?)"
    fi
  done
fi

# Opens Library -> Songs in a freshly started app and waits for the list.
open_songs() {
  dev am force-stop "$PKG" > /dev/null
  sleep 2
  dev am start -W -a android.intent.action.VIEW -d "$SONGS_LINK" "$PKG" > /dev/null
  sleep 6
}

if has_step jank; then
  say ""
  say "== Scrolling Library > Songs ($SCROLLS swipes, library: $LABEL) =="
  open_songs
  dev dumpsys gfxinfo "$PKG" reset > /dev/null
  X=$((W / 2))
  TOP=$((H * 30 / 100))
  BOTTOM=$((H * 75 / 100))
  # Down the list for the first half of the swipes, then back up, so a short list never runs out under the finger.
  HALF=$((SCROLLS / 2))
  dev "i=0; while [ \$i -lt $SCROLLS ]; do
    if [ \$i -lt $HALF ]; then input swipe $X $BOTTOM $X $TOP 280; else input swipe $X $TOP $X $BOTTOM 280; fi
    i=\$((i + 1)); done" > /dev/null
  sleep 1
  dev dumpsys gfxinfo "$PKG" > "$OUT/gfxinfo-$LABEL.txt"
  FRAMES=$(sed -n 's/^Total frames rendered: *//p' "$OUT/gfxinfo-$LABEL.txt" | head -1)
  JANKY=$(sed -n 's/^Janky frames: *//p' "$OUT/gfxinfo-$LABEL.txt" | head -1)
  say "frames rendered: ${FRAMES:-?}"
  say "janky frames: ${JANKY:-?}; goal under 5%"
  for p in 50 90 95 99; do
    say "${p}th percentile frame time: $(sed -n "s/^${p}th percentile: *//p" "$OUT/gfxinfo-$LABEL.txt" | head -1)"
  done
fi

# True while a media session of the app reports PLAYING (state 3; Android 16 prints it as "state=PLAYING(3)", older
# releases as "state=3"). Reads all the output, so nothing upstream gets SIGPIPE.
playing() {
  dev dumpsys media_session | awk -v pkg="package=$PKG" '
    index($0, pkg) { seen = NR }
    seen && NR - seen < 40 && (index($0, "state=PlaybackState {state=3") || index($0, "state=PlaybackState {state=PLAYING(3)")) { found = 1 }
    END { exit found ? 0 : 1 }'
}

# "PSS RSS" in kB from `dumpsys meminfo`: newer Android prints "TOTAL PSS: n TOTAL RSS: n", older only "TOTAL n ...".
mem_kb() {
  dev dumpsys meminfo "$PKG" | awk '
    /TOTAL PSS:/ { for (i = 1; i < NF; i++) if ($i == "TOTAL") { if ($(i + 1) == "PSS:") pss = $(i + 2); if ($(i + 1) == "RSS:") rss = $(i + 2) } }
    /^ *TOTAL +[0-9]/ && pss == "" { pss = $2 }
    END { print (pss == "" ? 0 : pss), (rss == "" ? 0 : rss) }'
}

# Where the native and anonymous memory sits, by mapping: `dumpsys meminfo -a` lists every mapping (libhermes, the
# malloc heap, ashmem, .so and .oat files), and `showmap` (root only, so emulators and rooted phones) gives the
# per-mapping Rss/Pss. Comparing the start and end files shows which mapping grew. Best effort: a missing tool is skipped.
mem_detail() {
  dev dumpsys meminfo -a "$PKG" > "$OUT/meminfo-a-$1.txt" 2>&1 || true
  pid=$(dev pidof "$PKG" | awk '{ print $1 }')
  if [ -n "$pid" ]; then dev "showmap -a $pid 2>/dev/null || su 0 showmap -a $pid 2>/dev/null" > "$OUT/showmap-$1.txt" || true; fi
  [ -s "$OUT/showmap-$1.txt" ] || rm -f "$OUT/showmap-$1.txt"
}

if has_step mem; then
  say ""
  say "== Memory while playing ($PLAY_MIN min) =="
  open_songs
  dev input tap "$((W / 2))" "$((H * TAP_Y_PCT / 100))"
  sleep 4
  if ! playing; then dev input keyevent KEYCODE_MEDIA_PLAY; sleep 2; fi
  if ! playing; then
    echo "nothing is playing: open Library > Songs and check TAP_Y_PCT (now $TAP_Y_PCT) hits the first song" >&2
    exit 1
  fi
  # The categories (Java heap, native heap, ...) at the start and the end say where a growth is.
  dev dumpsys meminfo "$PKG" > "$OUT/meminfo-start.txt"
  mem_detail start
  echo "minute,pss_kb,rss_kb" > "$OUT/meminfo.csv"
  for m in $(seq 1 "$PLAY_MIN"); do
    sleep 60
    read -r pss rss < <(mem_kb)
    echo "$m,$pss,$rss" >> "$OUT/meminfo.csv"
    echo "  minute $m: PSS $((pss / 1024)) MB, RSS $((rss / 1024)) MB"
  done
  dev dumpsys meminfo "$PKG" > "$OUT/meminfo-after-playback.txt"
  mem_detail end
  if playing; then say "still playing after $PLAY_MIN min: yes"; else say "still playing after $PLAY_MIN min: NO (playback stopped; check logcat)"; fi
  LAST=$(tail -1 "$OUT/meminfo.csv")
  PSS=${LAST#*,}
  RSS=${PSS#*,}
  PSS=${PSS%,*}
  MAXPSS=$(tail -n +2 "$OUT/meminfo.csv" | cut -d, -f2 | sort -n | tail -1)
  say "after $PLAY_MIN min of playback: PSS $((PSS / 1024)) MB, RSS $((RSS / 1024)) MB (peak PSS $((MAXPSS / 1024)) MB)"
  say "details: $OUT/meminfo-start.txt, $OUT/meminfo-after-playback.txt, meminfo-a-*.txt (every mapping), showmap-*.txt (when root)"
fi

say ""
say "raw numbers and dumps: $OUT"
