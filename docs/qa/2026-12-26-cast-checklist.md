# Android Cast on real receivers

Use a test Android install, a test library, and devices you control. Test a Chromecast, Google TV or Android TV receiver, Nest speaker, and a named speaker group individually. Record the Android build, receiver model and firmware, and whether the receiver and phone use IPv4 or IPv6. The Legion script builds x86_64 by default. Use `ABI=arm64-v8a ~/.cache/blednify-tools/legion-apk.sh "$PWD" cast` for a physical arm64 Android test install.

- [ ] Open Audio output in Classic, Poster, Flat, Vinyl, Cassette, and Silver. Open it again from the player menu. The same devices appear under their friendly names and a speaker group appears as one output. Close the picker and verify its mDNS discovery stops.
- [ ] With an API 37 device and a build targeting API 37, launch the app and play a local song before opening Audio output. The permission dialog appears when opening the picker. Deny it and verify the sheet explains why it needs local network access. Grant it from Android settings and reopen the picker.
- [ ] Start a song on the phone, seek to a known position, and select a receiver. Check the receiver starts near that position, the phone speaker falls silent, and the player and mini player identify the receiver. Repeat with a paused song. Select This phone or Stop casting from each state and check that position and play intent carry over.
- [ ] Confirm title, artist, album and available cover on the receiver. Play Blednify MP3, FLAC, PCM WAV and AAC-LC. Test an incompatible server song with conversion enabled and disabled. Test the signed stream from the receiver's network with GET, HEAD and a nonzero byte range.
- [ ] Play an imported file, a download and an SMB or WebDAV song. Seek forward and back. Test a known unsupported local ALAC or AIFF and confirm the sheet explains the format problem. Repeat with a protected older Blednify server, Navidrome and Jellyfin. Confirm only signed media links or private relay URLs reach the receiver. Test any progressive converted source separately, since its upstream server may decline Range.
- [ ] Start two compatible tracks and let the receiver advance. Check the second track takes over the queue, artwork, lyrics and elapsed time. Change Up next while the first song plays. Test repeat-one, repeat-all, shuffle, autoplay and the end-of-song and timed sleep settings.
- [ ] Test pause, play, skip, seek and like from the relevant notification, lock screen, headset, widgets, and Android Auto controls. Check the Cast device responds to the phone's hardware volume keys and the picker slider. Verify the Sound page explains which settings are phone-only.
- [ ] Turn the phone screen off for several transitions. Check Cast playback, notification and widget state when the phone wakes. Repeat during battery saver and after leaving the screen off long enough for doze.
- [ ] Close the receiver app from its TV UI, replace the media from another sender, and disconnect Wi-Fi on the phone in separate runs. Confirm loss leaves local playback paused at the last known position, without switching audio to the phone speaker. Restore Wi-Fi and check that an ongoing owned session rejoins. After another sender has taken over, check that the app leaves that playback alone.
- [ ] Kill the test app process while a direct server track is casting and reopen it. Check that the same track and clock return without relaunching the Default Media Receiver. Repeat after the remote queue advances, and then with a track using the phone relay, which may need to reload at the last position.
- [ ] Try to cast from an active listening room, then try to start and join a room while casting. Confirm the app gives the appropriate instruction to leave the room or stop casting.

The per-song relay is restricted to the advertised receiver IP. Record any speaker group that requests media from a different IP. Device-specific browsing, speaker groups, volume-key routing and doze behavior require hardware verification.

The format checks follow the Google Cast media support table. API 37 builds use the local permission because the in-app
picker discovers multiple devices and the phone can also accept receiver requests for relayed media.

- [Google Cast supported media](https://developers.google.com/cast/docs/media)
- [Android local network permission](https://developer.android.com/privacy-and-security/local-network-permission)
