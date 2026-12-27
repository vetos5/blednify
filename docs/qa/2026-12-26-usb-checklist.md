# Android bit-perfect USB DAC checklist

Use a dedicated Android 14 or later test device and a USB DAC that advertises Android's optional bit-perfect mixer behavior. The release APK is arm64. Keep the DAC or amplifier volume low before starting. Android can fix software volume at unity while using this mixer behavior.

## Prepare

1. Generate or obtain known integer PCM WAV and native FLAC fixtures in stereo at 16-bit / 44.1 kHz, 24-bit / 96 kHz and 32-bit / 96 kHz. Include two adjacent songs of the same format and a rate or depth the DAC does not offer. For sample comparisons, use fixtures with non-zero least significant bits and no ReplayGain processing in the reference.
2. Import the fixtures locally. If testing server playback, also put them on a staging server and set both network profiles to Original under Settings → Playback. Include a converted profile test later.
3. Enable EQ, spatial sound, pitch, a non-unity speed, skip silence, normalisation and a crossfade. Confirm the ordinary output honors them before turning on Bit-perfect USB.
4. Open Settings → Sound unplugged. Confirm the switch defaults off and the description asks for a compatible USB DAC. Confirm the row and settings search entry are hidden on Android 13 and on web.

## Confirm the Android mixer and track

1. Connect the DAC, select it as the system media output if needed, turn on Bit-perfect USB and play 16-bit / 44.1 kHz. Open the player file card. It should display the actual rated format and the name of the routed DAC.
2. Capture these dumps during playback on your test device.

   ```sh
   adb shell dumpsys audio > usb-audio.txt
   adb shell dumpsys media.audio_policy > usb-policy.txt
   adb shell dumpsys media.audio_flinger > usb-flinger.txt
   grep -nEi 'BIT_PERFECT|preferred mixer|Sample rate:|HAL format:|Channel mask:|Output device|Active Tracks' usb-flinger.txt usb-policy.txt
   grep -nEi 'package|session|state:started|USB_DEVICE|USB_HEADSET|becoming noisy|preferred mixer' usb-audio.txt
   ```

3. In `dumpsys audio`, find Blednify's active player in `PlaybackActivityMonitor` (usually `state:started`, `usage=USAGE_MEDIA` and a `sessionId`). Find the connected USB output under the device inventory. Use the UID, session and output device/port to correlate entries in the other dumps. The framework audio dump is routing and lifecycle evidence. OEM builds may include extra mixer information there.
4. In `dumpsys media.audio_policy`, look for `Preferred mixer audio configuration:` with the USB device port, the app's UID, and the selected sample rate, PCM format and channel mask. Check the active output/client flags for `AUDIO_OUTPUT_FLAG_BIT_PERFECT` if printed.
5. In `dumpsys media.audio_flinger`, find the output thread with Blednify's active track/session. Require `BIT_PERFECT` in that thread's type or flags and confirm `Sample rate:`, `HAL format:` and `Channel mask:` against the fixture. On AOSP, the standard encodings are `AUDIO_FORMAT_PCM_16_BIT`, `AUDIO_FORMAT_PCM_24_BIT_PACKED` and `AUDIO_FORMAT_PCM_32_BIT`. Stereo normally has mask `0x3`. A preferred mixer entry alone proves only that the preference was accepted. A DAC rate display alone cannot prove that its samples arrived untouched.
6. Repeat for each offered WAV and FLAC format. Compare 24 packed and 32-bit integer as separate capabilities. A DAC that offers only 32-bit PCM should fall back for a 24-bit source. If available, capture the digital output and compare signed interleaved samples with a trusted lossless decode after aligning the start and compensating for any transport padding.

## Transitions and fallback

- Play two adjacent songs of the same exact format, including while the screen is off. Listen for a gap and check the same output thread/track is retained. Seek, pause, resume and test next/previous from the notification.
- Advance to another supported rate or depth. Verify the active preference and output change to that format. Advance to an unoffered format and verify audible ordinary playback, an explanation in the file card, and restored processing.
- While a supported song is playing, change EQ, pitch, speed, silence skip or normalisation and start a sleep timer. The active path should stay unchanged and the timer should stop playback without a fade. Turn the switch off mid-song and verify ordinary processing resumes at the same position and the preferred mixer entry disappears.
- Unplug during playback. Expect the usual pause and no retained mixer entry for the removed device. Reattach and resume, then verify the preference and active track again. Also test selecting another Android output with the DAC still attached.
- Let the last song end. Repeat after clearing the queue and after force-stopping the test app. Verify no preferred mixer entry or active bit-perfect track remains for Blednify.
- Play a converted server stream. Verify the file card explains that the original is needed and the Sound page links to Streaming quality. Confirm the saved quality stays unchanged. Change to Original and start the song again to test negotiation with the new source.
- With USB mode selected, join a room. Confirm it uses the ordinary output and keeps in step by speed, without audible jumps. Leave the room and confirm the personal queue can use the DAC again. Start casting while the file card shows bit-perfect USB. Confirm the receiver plays, the file card says USB is paused while casting, and the phone dumps show no preferred mixer entry or active bit-perfect session for Blednify. Select Stop casting and verify the same position resumes, the preference returns for a matching file, and ordinary playback resumes for an unsupported one.

## Offline checks

Run `apps/mobile/test/native/usb-pcm.sh` after `bun install` with Kotlin/JVM and a recent FFmpeg supporting 32-bit FLAC. It generates signed test samples, independently extracts WAV PCM, checks the integer FLAC decoder against the same reference, and passes decoded buffers through the production AudioTrack write boundary with simulated partial writes. It exercises byte preservation before Android's output. The physical checks above cover Media3 extraction on Android, DAC routing, and AudioFlinger/HAL behavior.

The opt-in integer decoder covers standalone FLAC. Other containers depend on Media3 and the platform decoders advertising matching integer PCM. For ALAC, devices that have no suitable decoder or report a changed depth use their existing playback path. The Android installer and system user interface can vary by vendor.

- [Android USB mixer attributes](https://developer.android.com/media/platform/improve-audio-playback)
- [AOSP AudioFlinger output thread dump](https://android.googlesource.com/platform/frameworks/av/+/refs/heads/main/services/audioflinger/Threads.cpp)
- [AOSP audio policy dump](https://android.googlesource.com/platform/frameworks/av/+/refs/heads/main/services/audiopolicy/managerdefault/AudioPolicyManager.cpp)
