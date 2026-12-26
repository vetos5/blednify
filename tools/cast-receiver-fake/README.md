# Cast receiver fixture

Run `tools/cast-receiver-fake/test-legion.sh` on the Legion to compile and run the Android-independent Kotlin sender against a loopback TLS receiver. It uses the Kotlin compiler and JVM JSON library already in the Android Gradle cache. It generates a disposable TLS certificate and leaves the emulator alone.

The JVM test compares CONNECT and PING wire bytes with protobuf output for the [node-castv2 README examples](https://github.com/thibauts/node-castv2#example) from `castv2@0.1.10`. It then checks LOAD, Range fetches, seek, pause, volume, queue advance, ownership checks, stall, takeover, disconnect and receiver closure.

See the [emulator checklist](../../docs/qa/2026-12-26-cast-emulator-checklist.md) for Android end-to-end testing. The fixture fetches only approved origins or the explicitly named relay peer and rejects HTTP redirects.
