# Android Cast emulator and fake receiver

Use the QA-owned emulator and an isolated test network. Give the emulator and fake receiver bidirectional IP connectivity for relay tests, and multicast visibility for DNS-SD. A NAT-only emulator may reach a test server but miss multicast advertisements or prevent the fake receiver reaching the phone's relay.

1. Build the x86_64 APK. Install it on the QA emulator using the project's device workflow.
2. Start a dedicated test Blednify server with two test songs and a listen token. Use songs you have permission to test with. Configure the app to use the test server address that the emulator and fake receiver can both reach.
3. Run the fake on an isolated interface. The HTTP fixture and control API listen only on the fake host's loopback. Replace the example addresses and emulator peer with your isolated network addresses.

   ```sh
   cast_test_dir=$(mktemp -d)
   openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=cast-fake \
     -keyout "$cast_test_dir/key.pem" -out "$cast_test_dir/cert.pem"
   python3 tools/cast-receiver-fake/receiver.py \
     --bind 192.0.2.10 --port 8009 --http-port 8010 \
     --cert "$cast_test_dir/cert.pem" --key "$cast_test_dir/key.pem" \
     --allow-origin http://192.0.2.10:8790 --relay-host 192.0.2.20
   ```

4. On that isolated test network, advertise the fake via Avahi, including the friendly name and model.

   ```sh
   avahi-publish-service "Blednify Cast fixture" _googlecast._tcp 8009 \
     'id=0123456789abcdef0123456789abcdef' 'fn=Blednify Cast fixture' 'md=Fixture receiver'
   ```

5. Select only Blednify Cast fixture from Audio output. Play, pause, seek, adjust volume, and allow the queue to advance. The fake verifies two disjoint ranges and reads the whole file for every load and preload. Check `curl http://127.0.0.1:8010/stats` on the fake host for successful fetches.
6. Run each failure separately. Start a fresh cast after any terminal failure.

   ```sh
   curl -f -X POST http://127.0.0.1:8010/stall
   curl -f -X POST http://127.0.0.1:8010/unstall
   curl -f -X POST http://127.0.0.1:8010/drop
   curl -f -X POST http://127.0.0.1:8010/takeover
   curl -f -X POST http://127.0.0.1:8010/close
   ```

   Check recovery from a short stall and a paused phone after loss, app closure, takeover, or a long stall. Direct media should rejoin an owned session after closing and reopening the app while the fake is still running. Confirm a takeover stays in control of its own playback.
7. If the emulator peer is reachable from the fake, repeat with a local MP3 and inspect the fetch count and seek behavior. Check port closure after Stop casting. From a separate test peer, verify that the relay refuses a request even with the correct path.

The fake verifies transport and HTTP behavior. It keeps a playback clock and sends statuses, with no audio device. Real Cast playback and device-specific codec support are covered by the [real receiver checklist](2026-12-26-cast-checklist.md).
