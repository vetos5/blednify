# Android surfaces device checklist

Use a release build with a saved multi-song queue. Include a downloaded song and server artwork that requires authentication. Test on Android 12 or 12L, a current Android version, and an older supported version for the dark fallback. Keep Android Auto and notification controls available for comparison.

- Add Player and Cover from the widget picker. Check their previews, wallpaper colors on Android 12+, rounded corners, clipping at increased font size, and TalkBack labels. Resize Player from four cells by one to four by two and back. The heart appears only at the taller size with a current track.
- Tap each cover to open Player. Test previous, play/pause, next, like and unlike. Switch songs from the app or Android Auto and check both widgets. Test queue edges and a track with no artwork. Leave playback paused and check that the widgets stay idle.
- Pause with a saved queue and kill the background process without force-stopping the package. Tap a widget's Play and verify the same queue and position resume, with one playback notification and no second player. Try after reboot, with no network and with a downloaded song. If a launcher denies the background launch, tap again after the widget switches to its direct app action.
- Manually add the Blednify tile. Check the playing and paused states, song subtitle on Android 10+, tap while locked, and cold tap. Cold tap should open the app and resume the saved queue. Check that the app never prompts to add the tile.
- Long-press each selectable launcher icon, including after switching variants. Check Search, Liked songs, Shuffle library, and Continue playing in a running app and after process death. Check shuffle with a local-only library, a server library and both together.
- Remove or switch a server login with a queue loaded. Verify artwork, title, and like state clear from both widgets and the tile. Clear Android app storage with widgets on the launcher and verify the launcher drops or masks the old views and that the widgets show their empty state when the package starts again.
- Recheck normal app, lock-screen and Android Auto controls after removing the widgets and tile.
