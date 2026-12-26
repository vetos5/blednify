#!/usr/bin/env bash
# Offline JVM test. Requires Python, FFmpeg with 32-bit FLAC support and kotlinc.
set -euo pipefail
here=$(cd -- "$(dirname -- "$0")" && pwd)
source_dir="$here/../../node_modules/expo-audio/android/src/main/java/expo/modules/audio/sound"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
python3 - "$work" <<'PY'
import pathlib, random, sys
root = pathlib.Path(sys.argv[1])
for bits in (16, 24, 32):
    rng = random.Random(bits)
    limit = 1 << (bits - 1)
    samples = []
    for i in range(12000):
        if i < 4000:
            left = i * (limit // 4096)
            right = left - (i % 43)
        elif i < 8000:
            left = right = 0
        else:
            left = rng.randrange(-limit, limit)
            right = rng.randrange(-limit, limit)
        samples.extend((left, right))
    samples[0:4] = [-limit, limit - 1, -1, 1]
    (root / f'{bits}.raw').write_bytes(b''.join(x.to_bytes(bits // 8, 'little', signed=True) for x in samples))
PY

for depth in 16 24 32; do
  rate=96000
  if [[ $depth == 16 ]]; then rate=44100; fi
  fmt="s${depth}le"
  ffmpeg -nostdin -v error -f "$fmt" -ar "$rate" -ac 2 -i "$work/$depth.raw" -c:a "pcm_$fmt" "$work/$depth.wav"
  ffmpeg -nostdin -v error -i "$work/$depth.wav" -f "$fmt" -c:a "pcm_$fmt" "$work/$depth.wav.raw"
  encodings=(fixed lpc)
  if [[ $depth != 32 ]]; then encodings+=(verbatim); fi
  for encoding in "${encodings[@]}"; do
    case "$encoding" in
      fixed) opts=(-lpc_type fixed -compression_level 5) ;;
      lpc) opts=(-lpc_type cholesky -compression_level 8) ;;
      verbatim) opts=(-lpc_type fixed -min_prediction_order 0 -max_prediction_order 0 -compression_level 0) ;;
    esac
    dest="$work/$depth-$encoding.flac"
    ffmpeg -nostdin -v error -i "$work/$depth.wav" -c:a flac -strict experimental -bits_per_raw_sample "$depth" "${opts[@]}" "$dest"
    ffmpeg -nostdin -v error -i "$dest" -f "$fmt" -c:a "pcm_$fmt" "$work/decoded.raw" -y
    cmp "$work/$depth.raw" "$work/decoded.raw"
    ffmpeg -nostdin -dump -i "$dest" -c copy -f null - 2>&1 |
      sed -n 's/^  size=\([0-9][0-9]*\)$/\1/p' > "$work/$depth-$encoding.packets"
  done
done
kotlinc "$source_dir/IntegerFlac.kt" "$source_dir/UsbPcm.kt" "$here/UsbPcmTest.kt" -include-runtime -d "$work/test.jar"
java -jar "$work/test.jar" "$work"
