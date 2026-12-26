#!/usr/bin/env bash
# Run on the Legion with its Android Gradle cache available.
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
tools="$root/tools/cast-receiver-fake"
sources="$root/apps/mobile/modules/cast/android/src/main/java/pro/vetos/blednify/cast"
cache=${GRADLE_USER_HOME:-$HOME/.cache/blednify-android/gradle}
compiler=$(find "$cache/wrapper/dists" -name 'kotlin-compiler-embeddable-*.jar' -print -quit)
json=$(find "$cache/caches/modules-2/files-2.1/org.json/json" -name 'json-*.jar' -print -quit)
libs=$(dirname "$compiler")
stdlib=$(find "$libs" -name 'kotlin-stdlib-*.jar' -print -quit)
tmp=$(mktemp -d)
receiver=
cleanup() {
  if [[ -n "$receiver" ]]; then kill "$receiver" 2>/dev/null || true; fi
  python3 -c 'import shutil,sys; shutil.rmtree(sys.argv[1])' "$tmp"
}
trap cleanup EXIT
java -cp "$libs/*" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-stdlib -no-reflect \
  -classpath "$json:$stdlib" -d "$tmp/test.jar" \
  "$sources/CastFrame.kt" "$sources/CastConnection.kt" "$tools/ProtocolTest.kt"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=cast-fake -keyout "$tmp/key.pem" -out "$tmp/cert.pem" 2>/dev/null
python3 "$tools/receiver.py" --port 18009 --http-port 18010 --cert "$tmp/cert.pem" --key "$tmp/key.pem" > "$tmp/receiver.log" 2>&1 &
receiver=$!
for _ in {1..20}; do
  if curl -fsS http://127.0.0.1:18010/stats >/dev/null 2>&1; then break; fi
  sleep 0.1
done
if ! java -cp "$tmp/test.jar:$stdlib:$json" pro.vetos.blednify.cast.ProtocolTestKt; then
  cat "$tmp/receiver.log"
  exit 1
fi
