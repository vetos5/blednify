# Blednify on Google Cast

The Android sender launches a [Custom Web Receiver](https://developers.google.com/cast/docs/web_receiver/basic). Google Cast loads the files in `site/cast/` on the TV. No TV APK is required. The Cast Application Framework handles media, queues and commands. The page reads the current track and playback clock from its PlayerManager.

## Enable a build

1. Deploy the entire `site/` directory over HTTPS, including `fonts/` and `img/`. The Pages workflow does this on changes to `site/` on main. The receiver URL for this repo is `https://vetos5.github.io/blednify/cast/`. Use your own trusted host for a fork. Its JavaScript can access signed playback URLs.
2. In the [Google Cast SDK Developer Console](https://cast.google.com/publish/), add a **Custom Receiver** named **Blednify** with that URL. For an unpublished receiver, [register the test device](https://developers.google.com/cast/docs/registration) and reboot it after registration takes effect.
3. Export `BLEDNIFY_CAST_APP_ID` with the assigned eight-character application ID in the Android build environment and rebuild the phone app. The ID is public. Use a local build for unpublished testing.
4. Test on a TV, then publish the receiver before enabling it for all users. Set the GitHub Actions repository variable `BLEDNIFY_CAST_APP_ID` and build a fresh APK. Further page updates at the same URL require only a site deployment.

An unset or blank ID selects Google's Default Media Receiver. Builds configured with an unavailable ID report a connection error. To revert, clear the variable and rebuild.

## Check on hardware

- Cast an HTTPS server track and a phone import over the local HTTP relay. Check both sound and artwork. The receiver device must be able to reach the media URLs, including the phone on the LAN.
- Check pause, seek, resume, queue advance, reconnect and stop. The record and mascot should pause together. Check a missing cover, a long Cyrillic title and a track over an hour.
- Run `bash tools/cast-receiver-fake/test-legion.sh` for sender protocol checks. The fake receiver does not run Google's Web Receiver SDK.
