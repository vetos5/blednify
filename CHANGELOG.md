# Changelog

User-facing changes per release. The newest is first; versions follow the app's version name.

## Unreleased / v0.2.3

### New
- **Composers.** Find songs by composer in Library → Genres, years, folders and see the composer in file info. Existing imports and server songs pick up the credits automatically.
- **Word timings from AMLL.** Turn on Download word timings in Settings → Playback to look for word-synced lyrics before LRCLIB. Your file’s lyrics still come first.
- **Receive over Wi-Fi.** Send files or folders from a browser on your home network to your Android library, without a cable or a server.
- **Android TV and Google TV.** The same APK runs on a TV with just the remote: a navigation rail, a focus ring, long-press OK
  or Menu for a song's ⋯ menu, and a player with the cover beside the sung lyrics, where left and right on the bar seek.
  First run shows a QR code to set the server up from your phone. Nothing changes on phones.
- **Bit-perfect USB.** On Android 14 and later, songs can go to a USB DAC exactly as they are in the file, without Android's
  mixer, if the DAC supports it. The file card says whether it is on. Off by default, in Settings → Sound.
- **Listen together.** Start or join a room from the player on a Blednify server. Share the queue and playback controls, and adjust the timing for your device. A name is optional (you show up as Guest) and there is no account.
- **Discord status.** Show the song your phone plays as “Listening to” in Discord. A small program on your computer
  (`tools/discord`) asks your Blednify server and tells Discord there, so the app never needs your Discord login. Off by default.
- **Cast on Android.** Use Audio output in the player to send music to a Google Cast device on your Wi-Fi network.
  A song that can't be cast is skipped with a note; one you pick yourself stays paused with the reason.
- **Network storage on Android.** Add an SMB share or WebDAV folder to stream its music in your library, or download songs for offline playback.
- **Landscape and tablets.** Turn the phone: the player puts the cover on the left and the controls on the right in every
  player style, lyrics run down the right half, album, artist and playlist pages show their header beside the songs, and the
  navigation and mini player share one slim row. Tablets and unfolded foldables get wider grids and lyrics or the queue
  beside the player. Your system's rotation lock keeps it upright. On a turned phone the Library keeps only its title
  and sections in place; pins and search scroll away with the list.
- **Sing along word by word.** Lyrics with word times (enhanced `.lrc`) fill each word as it is sung. Background vocals are
  smaller, and duets take sides when the file marks them.
- **Word by word in every song.** Most lyrics only say when a line starts. Their words now light up too, at a pace estimated from
  the line and the song. Lyrics page → ⋯ → Estimate word timings turns it off; it stays off under Fewer effects. The web app on a computer fills words
  the same way.
- **Translated lyrics** show under each line when your files have them (two lines with one time, or `song.uk.lrc` /
  `song.translation.lrc` next to the song). On Android, lyrics can also be sent to a translator app.
- **Lyrics page options.** Text size, alignment, blur for the other lines, and a ±0.5 s timing nudge remembered per song.
  The screen stays on while music plays (you can turn that off).
- **Share lyrics as a picture.** Pick up to six lines and put them on a card with the cover: three looks, story or square.
- Search Settings and jump straight to a highlighted control.
- Add an “Address at home” for your server: the app uses it on your home network once the server there proves itself (or, for Navidrome and Jellyfin over http, after you accept that it can’t), and your library, queue and downloads stay the same.
- Pin up to six albums, artists, or playlists at the top of Library.
- See an artist’s newest known release above their albums.
- Import M3U, M3U8, PLS, and XSPF playlists and review any unmatched songs.
- Browse the original folder structure of imported songs and Blednify server music.
- Import Android folders with cover images and synced lyrics, and check saved folders for new songs.
- Start song, album, or artist radio from your library and choose Familiar, Balanced, or Discovery autoplay.
- Browse device and server songs by genre, decade, or year.
- **Android home-screen widgets.** Add Player for transport controls and likes, or Cover for artwork and play/pause.
- **Blednify Quick Settings tile.** Add it manually to see the current song and play or pause.
- **Android launcher shortcuts.** Long-press any Blednify icon for Search, Liked songs, Shuffle library and Continue playing.
- **Dolby metadata for local imports.** Imported E-AC-3 files retain their channel count and Dolby Atmos flag.
- **Surround playback details.** The file card shows Dolby Atmos or surround formats, stereo fallback, and Android spatial audio status.
- **Compatible Dolby playback.** Streaming requests a High-quality stereo conversion when the device lacks a Dolby decoder.
- **Immersive audio metadata.** The server reports channel count and bitstream-signalled Dolby Atmos.
- **More audio formats.** The server indexes Dolby audio and Matroska audio files.
- **Stereo conversions.** Lower-quality streams downmix multichannel files to stereo.
- **Fewer effects (Android).** For slower phones: no blur, shadows, backdrops or tiny Bled. Settings → Navigation and effects.
  Expressive navigation is made of blur, so it is Floating while this is on and comes back when you turn it off.
- **Vibration off.** Settings → Navigation and effects → Vibration turns off every vibration in the app: buttons, swipes and tabs.
  On by default.
- **Blednify's social accounts** (Instagram, X, Mastodon) are in Settings → About.
- **Player styles.** Settings → Theme and colors (or the player's menu) → Player style: Classic (the default), Poster with the cover
  edge to edge, Flat, Vinyl with a spinning record, or Cassette. Poster and Flat also change the album page.
- **Colors from the cover.** The player, and the album page if you like, can take their colors from the cover art. On for the new
  styles, off for Classic.
- **The sung line and the file's format on the player.** Always there in the new styles; in Classic, turn on "Lyric line and
  quality on the player". The format says when the server converts the song.
- **Customize album** (Poster style): give an album your own poster image, logo, accent color and title font, from the album
  page's menu. They stay on this device.
- **Sound settings.** A new page, Settings → Sound. Everything on it is off until you turn it on.
- **Equalizer.** Ten bands, twelve presets and your own saved curves, with headroom taken care of so nothing clips. Paste an
  AutoEq (Equalizer APO parametric) profile for your headphones.
- **Spatial sound** for stereo songs on any headphones, Light or Wide. Multichannel and Dolby Atmos files are left as they are.
- **Playback speed** from 0.5× to 2×, keeping the pitch or not. Android also has pitch from −6 to +6 semitones.
- **Crossfade (Android)** of up to 12 seconds. Albums played in order stay gapless. The player keeps showing the ending song until it is over.
- **Skip silence (Android).**

### Changed
- **Fewer buttons and shorter texts.** The player's ⋯ menu keeps only what has no button on the player. The Library header has
  Genres, years and folders, and import on Android; stats are in Settings. Settings explain themselves in a line or two.
- **One Connect your server button on the first screen** instead of one per server type; the Server page starts with the choice of Blednify,
  Navidrome or Jellyfin. Theme and colors starts with the themes, and Player style is at the end.
- Play next and Add to queue for a whole album or playlist, in its ⋯ menu.
- Listening rooms send one invite with both links, and the timing controls stay hidden until you need them.
- The admin token is checked when you save it; one the server refuses is not saved.
- Network storage sits next to Server in Settings, and checking the import folder at start is a switch in Downloads.
- While casting, the mini player has a button to pick another output or stop.
- On Android, Expressive uses a tint while song lists scroll and restores the glass blur when they stop.
- Library search reuses the sorted song list. Android skips fades on small covers during scrolling, and the player stops polling the playback clock on pause.
- **Settings are a short menu now.** Server, Theme and colors, Navigation and effects, App icon, Playback, Downloads, Stats, Library
  backup, Admin and About each have their own page instead of one long scroll. "Open settings" buttons go to the page they mean.
- **Smoother while music plays (Android).** The progress bar no longer redraws the screen on every frame, and the player opens
  before the cards under it are built.
- **Sharp gaps around the glass pills.** In Expressive, and in Liquid Glass on iPhone and iPad, only the pills blur what is
  behind them, like Apple's own bars. The page between and under them is no longer hidden or blurred.
- **Easier to read Expressive.** Inactive tabs, Library sections and the artist in the mini player are brighter (darker in light
  themes), so they no longer fade into bright covers behind the glass.
- **Glass is gone from the navigation styles**, now that Expressive does the same with slimmer pills. If you had it on, you
  get Expressive. The styles are Classic, Floating, Expressive and Deck.
- **iPhone and iPad (web app): Liquid Glass is the default** navigation, in Expressive's place. A style you picked yourself
  stays.
- **Glassier Liquid Glass** on iPhone and iPad: clearer pills with a sharp, bright edge around a blurred middle, a darker patch
  under the open tab, and brighter icons, closer to Apple's own bars.
- **Fewer built-in themes.** Eight instead of twelve: Aurora, Amethyst, Ember and Starry night are gone, since they were little more
  than another accent color. If you had one on, it moves to My themes and looks the same.

### Fixed
- File info keeps the channel count and the Dolby Atmos mark for a queue restored after a restart.
- After the app was closed or killed, a song resumes within about a second of where it stopped, not up to five back.
- The Cassette player's label is no longer blank while the cover loads.
- Library no longer shows an empty pin row after switching servers.
- Loading a large server library and a long saved queue takes less work.
- Duet marks (`v1:`, `v2:`) no longer show as words when the app is newer than the server.
- **Missing notification cover (Android).** If the phone died while a cover was being saved, the notification and lock screen stayed without it for that song.
- **A crash on leaving the player (Android).** "Go to album" or "Go to artist" from the player, or a link opened over it,
  could close the app.
- **Links into a closed app (Android).** After Android had closed the app in the background, a link to it (also a
  launcher shortcut, the widget or the tile) only opened Home.
- **Playlist files imported as songs (Android).** Adding a folder or files turned an .m3u into a song that can't play.
- Tiny Bled's legs no longer take the taps on the mini player under her.

## v0.2.2 (2026-12-24)

### New
- **Silver 2000s.** A theme that looks like the desktop players of the early 2000s: brushed metal, a blue LCD library and
  a silver full player. On phones every section sits in its own framed window: Home, Search, the Library, album and playlist
  pages, the queue, stats and the cards under the player. Settings → Appearance → Theme.
- **Graphite 2000s.** The dark twin of Silver 2000s: the same windows, buttons and player in gunmetal, with dimmer blue LCDs.
- **Backlight color.** In both 2000s themes the accent picker is the backlight: pick a color (or your own) and the LCDs, title
  bars and selected buttons light up in it, while the metal stays. Saved themes and share codes keep it.
- **Deck navigation.** A fifth navigation style, for any theme (it takes the theme's colors): the mini player is a small hi-fi
  deck with an LCD (time, bitrate, format, a spectrum and the title), a seek slider, previous / play / next, and shuffle and
  repeat with green lamps. The spectrum is decoration, it does not analyse the sound. Drag the slider to seek, swipe the
  LCD to change song. There is also a **Metal** backdrop.
- **Tiny Bled.** The app's mascot can sit on the mini player, with any theme: Settings → Appearance → Tiny Bled. Pick her up,
  drop her or poke her; with no music she dozes. In the Library she peeks over the section chips.
- **Bled theme and a new app icon.** A theme in the mascot's colors, and a new default icon: the B mark with Bled peeking round
  its edge, with its own themed (monochrome) version. The plain neon note stays in Settings → App icon.
- **Liquid Glass on iPhone and iPad (web app).** The Glass navigation style follows Apple's look there: a clear tab bar with a
  glass droplet under the active tab, Search as its own round button, and a bar that folds beside the mini player as you
  scroll down. Tabs switch from the tab bar only, like in iOS apps. Android and desktop keep their Glass.
- **Select several songs.** Long-press a song (or choose Select in its menu) to tick songs on the left, tap more to add them,
  then use the bar at the bottom: add them to a playlist, play them next, add them to the queue, or open More to like,
  download, remove downloads, remove them from the playlist you are in, delete from the device and (admin) upload or delete
  from the server. Select all / Deselect all sits in the top bar; Back or ✕ leaves. In the web app's wide layout Ctrl/Cmd-click
  ticks a song, Shift-click ticks a range, Ctrl/Cmd+A ticks all and Esc leaves.
- **Streaming quality.** Settings → Playback → Streaming quality has separate Wi-Fi (default Original) and mobile data
  choices: Original, High (256 kbps), Normal (160), Low (96); mobile data defaults to Normal on a Blednify server, on Navidrome and
  on Codetta (any server that lists `transcodeOffset`, since skipping ahead works there) and to Original on Jellyfin and other
  Subsonic servers; a choice you made yourself is never changed. Settings → Downloads → Download quality sets what new downloads are made at, on every server (Navidrome and Jellyfin convert a download to MP3, which
  skips like any file). A
  Blednify server converts lossless files, and lossy ones well above the asked rate, to AAC once with ffmpeg and caches
  the copy (`TRANSCODE=0` turns it off, `TRANSCODE_CACHE_MB` bounds it); Navidrome gets `maxBitRate`. A change applies
  from the next song, never to the one playing, and the web app has one choice. About-the-file shows what is really on
  the phone next to the original.
- **Volume normalisation.** Settings → Playback → Volume normalisation (Off / Song / Album / Auto, default Auto) uses
  the ReplayGain tags of your files (and Navidrome's) so songs play at a similar level. It only turns loud songs down,
  never up, never past the file's peak, and works together with the sleep timer's fade. The server now reads those tags
  during a scan (the first scan after updating re-reads every file's tags once; nothing is removed or re-numbered).
- **Loudness.** Settings → Playback → Loudness (Quiet / Standard / Loud, default Standard) sets how loud normalised songs
  play: ReplayGain's reference level is conservative, so a fully normalised library can sound quiet; Standard (+2 dB)
  and Loud (+4 dB) cut loud songs less. Songs are still never amplified past their own level and never clip. Choose
  Quiet for the tags exactly as they are.
- **Several listeners on one server.** `LISTEN_TOKENS="alice:token1,bob:token2"` gives each person their own token for the
  same library (each keeps their own playlists and likes backup); `LISTEN_TOKEN` keeps working. The admin token stays a
  single one, and the server refuses to start with empty or duplicate tokens or a token equal to the admin token.
- **Jellyfin.** Connect to a Jellyfin server like a Navidrome one: **Use Jellyfin** on the welcome screen or in Settings →
  Server, sign in with your username and password. Your music libraries show as Home, Library, albums, artists and
  search; covers, synced lyrics (and LRCLIB as a fallback), ReplayGain, streaming quality (Original or 256 / 160 / 96 kbps
  AAC), offline downloads and Android Auto work as with the other servers. Likes sync with Jellyfin favourites, plays
  are reported to it (now playing, progress and played; queued while offline) when "Report plays" is on, and its
  playlists show up (read-only). Navidrome and Jellyfin convert as the song plays, which can't normally be skipped
  through: the app ignores the seek and says "Skipping ahead needs Original quality on this server" (that is why mobile
  data stays on Original there). On Android, converted Jellyfin songs stream as HLS and can be skipped. Backups, sharing
  links and Admin mode still need a Blednify server.
- **Codetta.** [Codetta](https://github.com/gavndev/codetta) (a self-hosted music library manager with an OpenSubsonic
  API) works as a Subsonic server: choose Navidrome / Subsonic in Settings → Server and sign in with the **app password**
  from Codetta's Settings → Music apps (not its own sign-in password). Checked against Codetta 0.22: browsing, search,
  covers, lyrics, likes as stars, plays, its mixes (they show up as server playlists), and streaming and download
  quality, including skipping ahead in a converted song. Skipping ahead now works on any Subsonic server that lists the
  OpenSubsonic `transcodeOffset` extension (asked once per login), not only on Navidrome.

### Fixed
- **Album, artist and mix pages of a Codetta or Navidrome server load a sized cover.** The cover tiles and the blurred
  glow behind a page asked for the full original (up to 1000+ px on Codetta, several megapixels on Navidrome); they now ask
  the server for a resize bucket, as for a Blednify server. A server that ignores `size` still sends the original.
- **Coming back to Navidrome or Codetta.** After switching Settings → Server to another type and back, the Navidrome / Subsonic
  tab shows the address and username you used before (the password is never kept and is typed again). Removing the server
  forgets them; a different type's address never carries over.
- **Empty downloads.** A downloaded song whose file was cut to 0 bytes (or short) by a crash or a full phone no longer
  counts as downloaded: it is dropped at the next start, so it can be downloaded again, and an empty answer from the
  server is retried instead of saved.
- **Likes made elsewhere on Navidrome, Codetta and Jellyfin.** A song starred in another app or on the server's own page now
  shows up in Library → Liked when you open the list (checked at most once a minute), not only after restarting the app.
- **Artist tiles on Codetta.** Library → Artists said "0 songs" under every Codetta artist (it only counts albums); the tile now
  shows the album count, or nothing when neither is known, and "Most songs" falls back to albums there.
  Artists made from songs on the phone (downloads, imports) now say albums there too instead of "1 song" between tiles that say
  "3 albums", and "Most songs" orders them by albums.
- **Seek bar on the lock screen after a song follows by itself (Navidrome, Codetta).** A converted song that started on its own
  after the previous one ended had no working seek bar on the lock screen, notification or in the car (and a seek from there
  was ignored) until you seeked in the app. It now has one from its first second, and a late-learned song length reaches
  the lock screen at once.
- **Long Codetta ids and file names.** A download whose server id is too long for a file name (a long path in a
  non-Latin script) is saved under a short name instead of failing; word-by-word timing tags a server leaves in synced
  lyrics no longer show up in the lines.
- **Skipping ahead in a converted Navidrome song.** At a lower streaming quality Navidrome converts as the song plays, which
  used to make the app refuse the seek. It now asks Navidrome to start the stream at the second you chose (`timeOffset`):
  the bar keeps the song's own position and length, the next song still follows without a gap. Another Subsonic server that
  hasn't said it is Navidrome, and Jellyfin outside the Android app, keep the "Skipping ahead needs Original quality" message,
  and the note under Settings → Streaming quality, which said you can't skip ahead on Navidrome, now says so only for them.
- **Lock-screen clock in the web app after skipping ahead (Navidrome, Codetta).** In the browser or the iPhone app, a converted
  song that you skipped into showed the stream's clock (starting again at 0:00 and ending at the song's remainder) on the lock
  screen and Control Center; it now shows the song's own length and position, and a seek from there lands where you point.
- **Seeks from the lock screen, notification and car on a converted song.** A converted Navidrome song now shows the
  song's own length, a clock and a seek bar there (it used to show none), and a seek takes the same path as the in-app bar:
  the song is reloaded at that second, with no restart and no gap before the next song. A stream that can't be skipped
  ignores the seek instead of restarting the song.
- **The clean-up after the login scrub is retried.** When v0.2.2 removes a saved Navidrome or Jellyfin login from the
  library database it also rewrites the file so the old bytes are gone from disk. If the app was closed or the phone was
  short of space before that finished, it now tries again on the next launch (until it has finished once) instead of
  leaving them.
- **Jellyfin 10.10: artist lists.** Jellyfin 10.10 counts one artist fewer than it lists; the app now trusts what the page
  holds, so the list can't stop one artist short.
- **Subsonic servers with hex ids.** A Subsonic server whose ids happen to be 32 (or 16) hex digits, like Jellyfin's or
  Blednify's, no longer loses its stars, covers and lookups to the check that tells servers' ids apart: the server's own
  song lists overrule that check for it.
- **The old server's songs after a switch.** After switching between Blednify, Navidrome and Jellyfin, Home, Library →
  Recents and Liked and the car's "Jump back in", "Recently played" and playlists no longer list the previous server's
  songs (they could not play, and the car answered "browse failed"). They are hidden, not deleted: switching back shows
  them again. Android Auto also forgets the old server's saved folders, and "Jump back in" leaves out the old server's
  albums even for songs you downloaded (the songs still play offline; their album could not be opened).
- **Switching between two Navidrome / Codetta servers (or logins).** Home, Library → Recents and Liked and the car no longer show
  the other server's songs (with placeholder covers) after a switch from one Subsonic server to another, or to another user on
  the same server: what you play and like is now remembered per server and login (never with the password). They are hidden,
  not deleted: switching back shows them again. What you played before this update counts as the server you are signed in to now.
  Songs you downloaded stay playable whichever server they came from. If two users of one server play the same song, it is one
  entry that follows whoever played it last.
- **Signing in can never remove your stars.** The likes ⇄ stars (Navidrome, Codetta) and favourites (Jellyfin) sync now removes
  a song's star on the server only for a song you unliked on this phone. A fresh sign-in, the first sync after switching
  server, or a phone whose likes were lost no longer unstars anything: the server's stars win and come back as likes. Likes of
  another server or login are not offered to this one.
- **Covers after switching server.** Switching between Blednify, Navidrome and Jellyfin no longer asks the new server for
  covers of the old one's songs, albums and playlists (they showed as errors in its log); those items show their tile
  until the new library loads.
- **No Navidrome or Jellyfin login in saved data.** Their protocols carry the login in every stream and cover URL, and
  the app used to save those URLs with your liked songs, playlists, downloads, recent searches and Android Auto's
  library. They are now built when needed and never saved; this update cleans what an older version saved (your
  likes, playlists and downloads are untouched). Android Auto's covers still load with the app closed.
- **Leaving a Jellyfin account ends its sign-in.** Signing in again, switching account or server type, or removing the
  server now logs the old token out on the Jellyfin server (best effort, 3 s), so it doesn't linger in the server's
  Devices list. Only changing the address keeps the sign-in.
- **A long lossless song converting for the first time no longer fails to start.** The player waited 10 s for the
  server's answer and the app retried at 8 s, which restarted the conversion; both now allow far longer (60 s and 45 s)
  while a dead connection is still noticed by the server check.
- **Switching server type no longer leaves the old server's songs behind.** The play queue drops the songs of the server
  you left (downloads and imported songs stay), Navidrome is no longer asked about Jellyfin or Blednify song ids
  (no more stray stars, play reports or lookups), and a song a server doesn't know is looked up for its volume
  normalisation tags once, not at every song change.
- **Web: volume normalisation, Loudness and the sleep fade for the iPhone web app (needs a check on a real iPhone).**
  Safari ignores a web page's volume, so the app now sets the level through a Web Audio gain on the shared player (only
  on iPhone/iPad, only for songs of the server that hosts the app; Navidrome or Jellyfin on another address play at full
  level, and Settings says so). It also asks iOS for the "playback" audio session, so the silent switch should not mute
  Web Audio. Only checked in Chrome made to look like an iPhone against a staging server (a -12 dB song plays 0.316 times
  as loud as the source, an untagged one at 1, desktop browsers still use the element's volume), not on real Safari: the
  silent switch, the sleep fade, a locked screen and a phone call are untried. The store text for the Android app leaves
  this out until then.
- **Repeat-one after skipping ahead in a converted Navidrome song.** It used to loop only the part from where you
  skipped to; now it plays the whole song again from its start.
- **Navidrome quality note and seek bar right after Save.** The "can't skip ahead" sentence no longer shows under the
  quality rows until Settings is reopened, and the first song after a fresh Navidrome login gets its seek bar at once.
- **Search no longer shows the old server's results after a switch.**
- **Settings → Server: Save waits for the login, and the address follows the server type.** On a Navidrome or Jellyfin
  tab, Save stays off until the username and password are filled (or the saved login is kept), and switching the server
  type no longer carries the other type's address over (it shows that type's saved address and username, or empty
  fields; an address you typed stays). "Use Navidrome" / "Use Jellyfin" opens the form the same way. Only one server is
  saved, so another type's earlier address is not remembered.
- **A queued conversion isn't dropped while a request still waits for it.** A request with no hang-up signal now counts as
  waiting, so other listeners for the same song leaving can't cancel the job it is waiting on (server).
- **Plainer settings.** The server address hint matches the server type (`:8787`, `:4533` for Navidrome, `:8096` for
  Jellyfin). About the file shows a converted song's real format (no bit depth, the resampled rate) from the quality it
  started with, not the setting as it is now. A browser with no way to set a level (no volume,
  no Web Audio) says that volume normalisation and Loudness aren't available instead of showing controls that do nothing.
- **Volume normalisation at song boundaries (Android).** The next song's level is now applied by the player itself as
  it starts, so a song that begins with the screen off or in the car no longer plays a moment at the previous song's
  level before the app catches up.

## v0.2.1 (2026-12-14)

### New
- **New music appears on its own.** The server rescans the music folder every 10 minutes (`SCAN_INTERVAL_MIN`, `0` turns
  it off), so files you copy in show up without a manual rescan.
- **New songs appear without a pull to refresh.** When the server's song count changes (a rescan, an upload) the app
  notices on its next check (when you open it, then every minute) and refreshes Home, Library and search. Not for
  Navidrome, which has no such count.
- **Logins in the Android Keystore.** Your server token, admin token, Navidrome login and ListenBrainz token are now
  stored encrypted by Android instead of as plain text in the app's storage. Nothing to do on update: you stay
  signed in and existing logins are moved on first use, and the old plain copies are wiped from the app's storage
  file once. Android Auto's saved copy of the server token (used for cover art) is sealed the same way.

### Changed
- **Settings controls look like controls.** The server type is a "Blednify | Navidrome / Subsonic" switch at the top
  of the Server card (it was a small accent-coloured sentence), and the ListenBrainz token link is a button that
  opens listenbrainz.org.
- **Library sections within thumb reach.** The section chips (Playlists, Recents, Albums, Liked…) moved from the top
  of the Library to just above the mini player and the navigation, and the Library now opens on the section you were
  last in.
- **Appearance → Navigation** shows what each style does under its preview, and Expressive's preview now shows its
  active tab with the name inside the pill, so it no longer looks like Glass.
- **Smaller cover downloads on the phone.** Each cover is fetched from your Blednify server at the size it is shown
  (a small copy for list rows, a large one for the player) instead of the full-size original, as the web app always
  did, so browsing uses less data.
  Local songs, downloads, Navidrome covers and Android Auto are unchanged. Build with
  `EXPO_PUBLIC_NATIVE_SIZED_COVERS=0` to turn it off.

### Fixed
- **Glass and Expressive no longer show sharp content around the pills.** Rows and covers used to peek out, unblurred,
  between the mini player and the navigation pill and below it. The gaps and the strip under the pills are now hidden
  (on Android) or blurred (on the web), with no dark fade above the pills, and the pills still blur the page behind them.
  In these two styles the Library's section chips are now one glass pill made like the navigation pill: see-through,
  with the songs and covers behind it blurred, and a sliding highlight on the selected section. Floating and Classic
  look as before.
- **Taps no longer reach rows hidden behind the bottom bar.** In Floating, Glass and Expressive, a tap on the gaps
  around the navigation pill, the mini player or the Library chips used to open the song scrolled out of sight under them.
- **Tidier Library chips and Settings text.** The Library's section chips sit on a soft backdrop, so a bright cover scrolling
  under them no longer shows between the chips (all navigation styles, light and dark), and short last lines in
  Settings descriptions no longer end on a lone word.
- **Android Auto no longer opens empty folders when the app starts late.** "New on server", Albums, Artists and
  recent searches show what they held last time straight away and refresh once the app has loaded.
- **Android Auto picks up changes while a folder is open.** A song you like, or a list that refreshed, now shows in
  the car without leaving and reopening the folder.
- **Save in Settings keeps the token you just typed.** Pressing Save straight after typing the access token could
  store the token from before (an empty one on a fresh install, ending in "Server needs a token").

## v0.2.0 (2026-12-12)

### New
- **Navidrome and other Subsonic servers.** Sign in with your username and password (Settings → "Using Navidrome or
  another Subsonic server?"). Plays are scrobbled, likes sync with stars, and the server's own playlists show up
  next to yours (read-only).
- **First-run welcome** with every way in: connect your Blednify server, use Navidrome, try the public demo
  server, or import music from the phone.
- **Android Auto** shows tabs with albums, artists, playlists and search, with cover art, and your mixes can be
  played from the car.
- **Like heart** in the media notification, on the lock screen and in the car.
- **Sleep timer** in the player: 5 to 60 minutes or the end of the current song. The volume fades out at the end,
  and you can add time while it runs.
- **Made for you:** "On repeat" and "Forgotten favorites" mixes, built on the phone from your own plays (they
  appear after a few days of listening, with statistics on).
- **Download liked songs** keeps every liked song available offline. It leaves 1 GB of storage free and waits
  when the phone runs low.
- **Library sort and filter** for songs, albums and artists.
- **ListenBrainz scrobbling** (off until you paste your own token in Settings); plays are queued while offline.
- **Make your own themes.** Pick any accent or background with a color picker that previews the whole app as you
  drag (and warns when a pick would be hard to read), choose a backdrop (none, stars, night sky or glow), save the
  result under **My themes**, and share it as a short text code that a friend can paste into **Import a theme**.
- **Four navigation styles** (classic, floating, glass and the new expressive one) and **twelve launcher icons**
  (Settings → Appearance and Settings → App icon).
- **Support:** donation addresses in Settings, on the website and in the README.

### Changed
- A custom background color is now adjusted when it is too close to mid-grey to read, so text always has enough
  contrast. If you had picked such a color, it may look a little lighter or darker after updating.
- The release APK is much smaller: native libraries are compressed (the arm64 APK is about 27 MB, measured on the CI build, down from about 55 MB).
- `docker compose up -d` works without a Cloudflare token. The Cloudflare tunnel is opt-in
  (`COMPOSE_PROFILES=tunnel`) and the published address is `BIND` (set `BIND=0.0.0.0` for LAN use).
- The APK is built without Google's dependency metadata blob (F-Droid / IzzyOnDroid friendly).

## v0.1.0

First public release: Blednify server and app, synced lyrics, offline downloads, Android Auto basics, Encore, the
iPhone web app and the desktop layout.
