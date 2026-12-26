# Android network storage

## Device check

1. Use the Legion emulator reserved for QA. Install the x86_64 release build at `~/blednify-apks/netfiles.apk` on the Legion. For a baseline comparison, use an unmodified release build from `52336c3` with the same ABI. Open Settings and Library → Import music. Both should lead to Network storage. Settings search should find “SMB” and “WebDAV”. On web, search and both entry points should omit Network storage.
2. Start a disposable Samba share requiring SMB 2 or 3 and a disposable WebDAV server. Give each a read-only music folder with small and large MP3, FLAC, and M4A files, nested folders, and names containing spaces, non-Latin characters, `#`, and `%`. Add an embedded cover to one song, `cover.jpg` or `folder.jpg` beside another, and matching `.lrc` lyrics beside a third.
3. Add SMB with a host reachable by the emulator and the share name in its own field. Test a bad password, unknown host, and missing share before saving a working configuration. Repeat for HTTPS WebDAV with a valid certificate and with an untrusted certificate. Verify a plain HTTP WebDAV address prompts for consent before testing or saving. Confirm a trusted LAN endpoint and verify its music scans.
4. Scan a source with several thousand files. Navigate away, scroll Library, and return to see progress. Cancel one scan and check that previously indexed tracks remain. Rescan to completion, then change one song, change one sidecar, add one file and remove one file. Rescan again. Check the affected metadata, art and lyrics, along with the added and removed entries.
5. Find a share track in Library, Search, Albums, Artists and Folders. Like it, add it to a playlist, queue it, play it through the recent list, and confirm the queue survives a force-stop and relaunch. Seek near the end, back to the middle and repeatedly in quick succession. Leave a long track playing with the screen off. Restart the NAS or switch networks, then check brief interruptions resume and a prolonged outage skips unavailable songs. A failed rescan must preserve all indexed tracks.
6. Download a share track with no Blednify server configured. Enable airplane mode and replay and seek offline. Remove the download and confirm the share still contains the original. Remove the source from Settings and verify its library entries disappear. Check that removing or editing a source never changes NAS files.
7. Export a library backup. Verify no source password or transient loopback URL appears in the export or logs. Reopen the app, then verify stream playback uses the current process’s loopback URL.

## Disposable ProDesk shares

Set `NETFILES_HOST` to a ProDesk address reachable from the Legion emulator. Enter that address in the SMB host field with port `24445` and share `Music`. For WebDAV, use `http://<NETFILES_HOST>:24880/`. Use the `nettest` login with the generated test password in both forms.

```bash
NETFILES_PASSWORD=$(openssl rand -hex 12)
docker run -d --memory=256m --name netfiles-samba \
  -p "${NETFILES_HOST}:24445:445" -v "$HOME/.cache/bqa/music:/music:ro" \
  dperson/samba -u "nettest;${NETFILES_PASSWORD}" -s 'Music;/music;yes;yes;no;nettest' \
  -g 'server min protocol = SMB2_02'
docker run -d --memory=256m --name netfiles-dav \
  -p "${NETFILES_HOST}:24880:8080" -v "$HOME/.cache/bqa/music:/music:ro" \
  rclone/rclone serve webdav /music --addr :8080 --user nettest --pass "$NETFILES_PASSWORD"
```

Restart both with `docker restart netfiles-samba netfiles-dav` during the playback check. When finished, stop the two containers with `docker stop netfiles-samba netfiles-dav` and remove them with `docker rm netfiles-samba netfiles-dav`.

## JVM protocol check

The standalone Gradle project at `apps/mobile/modules/net-files/jvm` compiles the same network and loopback Kotlin classes as Android. Run `./gradlew -p ../modules/net-files/jvm test` from the generated `apps/mobile/android` directory in the Legion build container. Pure byte-range and interruption tests run without fixtures. For real-server tests, put a two-line file at `/tmp/netfiles-fixture` inside the container with the fixture host on the first line and its disposable password on the second. The test uses `nettest`, Samba share `Music` on port 24445, rclone WebDAV at port 24880, and Apache Digest WebDAV at port 24881 under `/dav/`. Mount the QA music read-only on ProDesk. When `jvm/build/netfiles-restart` contains `ready`, restart the fixture containers and overwrite the marker with `restarted`. Remove the containers when the test finishes.

## Dependencies

- SMBJ 0.15.0 implements SMB 2/3 under Apache 2.0 and its JAR is 683,808 bytes. jcifs-ng 2.1.10 is LGPL, also handles SMB1, and its JAR is 822,626 bytes. SMBJ has the more recent upstream release. The Android build uses SMBJ's direct Bouncy Castle primitives and R8 can shrink the dependency. [SMBJ releases](https://github.com/hierynomus/smbj/releases), [SMBJ artifact](https://repo.maven.apache.org/maven2/com/hierynomus/smbj/0.15.0/), [jcifs-ng artifact](https://repo.maven.apache.org/maven2/eu/agno3/jcifs/jcifs-ng/2.1.10/)
- WebDAV uses the existing OkHttp stack and okhttp-digest for authentication. Directory properties use the MIT-licensed XML parser already present in the Expo dependency tree. [okhttp-digest](https://github.com/rburgst/okhttp-digest), [xmldom](https://github.com/xmldom/xmldom)
