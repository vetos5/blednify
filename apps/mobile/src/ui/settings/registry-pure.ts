import type { SettingsPage } from './pages';

type SearchPage = SettingsPage | 'appearance' | 'app-icon';

export type Visibility = 'native' | 'web' | 'android' | 'usb' | 'phone' | 'mascot' | 'vibration' | 'eq' | 'eqOn' | 'spatial' | 'speed' | 'transitions' | 'gapless' | 'gain' | 'loudness' | 'external' | 'blednify' | 'listenbrainz' | 'admin' | 'upload' | 'listenbrainzOff' | 'effects' | 'appIcon' | 'hasKey' | 'backupConnected' | 'classicPlayer' | 'coverColors' | 'picker' | 'notTv' | 'cellular' | 'discord';

type Setting = {
  page: SearchPage;
  title: string;
  caption: string;
  when?: Visibility;
  aliases?: string;
};

const QUALITY_CAPTION = 'Original plays the file as it is. High is 256 kbps, Normal 160 and Low 96. Songs already at or below that stay as they are. A change applies from the next song.';

export const SETTINGS = {
  "streaming-quality": { page: "playback", title: "Streaming quality", caption: "Choose how much data streaming uses.", when: "native", aliases: "bitrate audio sound" },
  "streaming-quality-web": { page: "playback", title: "Streaming quality", caption: `${QUALITY_CAPTION} Browsers can't tell mobile data from Wi-Fi, so this is one choice.`, when: "web", aliases: "bitrate original high normal low audio sound" },
  "on-wi-fi": { page: "playback", title: "On Wi-Fi", caption: QUALITY_CAPTION, when: "native", aliases: "wifi wireless" },
  "on-mobile-data": { page: "playback", title: "On mobile data", caption: "Used whenever the phone isn't on Wi-Fi or wired. Lower quality uses less data.", when: "cellular" },
  "volume": { page: "playback", title: "Volume", caption: "" },
  "volume-normalisation": { page: "playback", title: "Volume normalisation", caption: "Evens out loud and quiet songs using the ReplayGain tags in your files. Song levels every song on its own, Album keeps an album's own dynamics, Auto picks between them. Songs without tags play as they are.", when: "gain", aliases: "normalization replaygain quiet loud" },
  "loudness": { page: "playback", title: "Loudness", caption: "How loud normalised songs play. Quiet follows the tags exactly; Standard and Loud cut loud songs less. Nothing clips.", when: "loudness" },
  "queue": { page: "playback", title: "Queue", caption: "" },
  "autoplay-similar-songs": { page: "playback", title: "Autoplay similar songs", caption: "When what you play runs out, keep going with more by the same artist, then the same album, then the rest of your library.", aliases: "queue recommendations continuous" },
  "report-plays-to-the-server": { page: "playback", title: "Report plays to the server", caption: "Shows what's playing on the server and counts your plays there (and on Last.fm or ListenBrainz, if the server sends them on). Likes sync either way.", when: "external", aliases: "scrobble last fm" },
  "download-on-wi-fi-only": { page: "downloads", title: "Download on Wi-Fi only", caption: "Pause downloads on mobile data.", when: "cellular", aliases: "wifi wireless" },
  "download-quality": { page: "downloads", title: "Download quality", caption: "Choose the quality of new downloads." },
  "download-liked-songs": { page: "downloads", title: "Download liked songs", caption: "Keeps every song you like on this phone, so it plays without a connection." },
  "lyrics": { page: "playback", title: "Lyrics", caption: "", aliases: "words subtitles" },
  "amll-lyrics": { page: "playback", title: "Word timings from AMLL", caption: "Before LRCLIB, download an index from GitHub and match on this device. GitHub (raw.githubusercontent.com) sees your IP and the matched lyric file ID for this song or the next, which can identify it. No titles or artists are sent to GitHub.", aliases: "ttml lyrics words karaoke" },
  "find-lyrics-online": { page: "playback", title: "Find lyrics online", caption: "For missing lyrics, send title, artist, album and duration to LRCLIB (lrclib.net). Blednify servers control their own LRCLIB lookup." },
  "bit-perfect-usb": { page: "sound", title: "Bit-perfect USB", caption: "Play original audio directly to a compatible USB DAC.", when: "usb", aliases: "dac lossless hi-res" },
  "between-songs": { page: "sound", title: "Between songs", caption: "", when: "transitions" },
  "equalizer": { page: "sound", title: "Equalizer", caption: "Ten bands, presets and AutoEq headphone curves", when: "eq", aliases: "eq bass treble headphones" },
  "spatial-sound": { page: "sound", title: "Spatial sound", caption: "Widens stereo songs and eases hard left and right mixes, on any headphones. Multichannel and Dolby Atmos files are left as they are.", when: "spatial", aliases: "stereo surround widen" },
  "speed-and-pitch": { page: "sound", title: "Speed and pitch", caption: "", when: "speed" },
  "keep-pitch": { page: "sound", title: "Keep pitch", caption: "A faster or slower song stays in tune. Off, it sounds like tape.", when: "speed" },
  "keep-albums-gapless": { page: "sound", title: "Keep albums gapless", caption: "Songs of one album in album order are not mixed.", when: "gapless" },
  "skip-silence": { page: "sound", title: "Skip silence", caption: "Jumps over silent parts inside and between songs.", when: "transitions" },
  "listening-stats": { page: "stats", title: "Listening stats", caption: "" },
  "keep-listening-stats": { page: "stats", title: "Keep listening stats", caption: "Keeps daily play totals for your stats and Encore, never when each song played. The server backup is encrypted with your library key, so the server can’t read it." },
  "listenbrainz": { page: "stats", title: "ListenBrainz", caption: "", aliases: "scrobble" },
  "listenbrainz-token": { page: "stats", title: "ListenBrainz token", caption: "Connect your account to send your listens.", when: "listenbrainzOff", aliases: "scrobble connect login" },
  "send-listens-to-listenbrainz": { page: "stats", title: "Send listens to ListenBrainz", caption: "Send your listening activity to ListenBrainz.", when: "listenbrainz" },
  "discord": { page: "stats", title: "Discord", caption: "", when: "discord", aliases: "rich presence" },
  "discord-status": { page: "stats", title: "Discord status", caption: "Tells your server the title, artist, album and position of the song playing here, so a small program on your computer can show it in Discord. The server keeps only the current song, in memory.", when: "discord", aliases: "rich presence now playing computer" },
  "fewer-effects": { page: "navigation", title: "Fewer effects", caption: "For slower phones: no blur, shadows, backdrops or tiny Bled. Expressive navigation needs the blur, so it becomes Floating.", when: "android", aliases: "performance animations low end speed" },
  "tiny-bled": { page: "navigation", title: "Tiny Bled", caption: "Sits on the mini player, with any theme. Pick her up or poke her.", when: "mascot" },
  "vibration": { page: "navigation", title: "Vibration", caption: "Light ticks on buttons, swipes and tabs. Off means the app never vibrates.", when: "vibration" },
  "admin-mode": { page: "admin", title: "Admin mode", caption: "Upload music to your server and manage its library.", when: "blednify" },
  "admin-token": { page: "admin", title: "Admin token", caption: "The server’s ADMIN_TOKEN, for uploads, deletes and rescans.", when: "admin", aliases: "password key" },
  "upload-music": { page: "admin", title: "Upload music", caption: "Send audio files from this phone to the server.", when: "upload" },
  "import-playlist": { page: "admin", title: "Import playlist", caption: "Copy a Spotify, SoundCloud or YouTube playlist to the server.", when: "admin" },
  "duplicate-artists": { page: "admin", title: "Duplicate artists", caption: "Merge artists written differently.", when: "admin", aliases: "merge" },
  "rescan-library": { page: "admin", title: "Rescan server library", caption: "Pick up files added to the music folder, or review missing songs.", when: "admin", aliases: "refresh scan missing" },
  "server-type": { page: "server", title: "Server type", caption: "Blednify, Navidrome, Subsonic or Jellyfin" },
  "server-address": { page: "server", title: "Server address", caption: "Where your music server is", aliases: "url host connection" },
  "home-address": { page: "server", title: "Address at home", caption: "A second address of the same server, used while you’re on your home network. Save it while you’re there.", when: "native", aliases: "lan wifi local away public ip http" },
  "access-token": { page: "server", title: "Access token", caption: "Authorizes this phone on your Blednify server.", when: "blednify" },
  "username": { page: "server", title: "Username", caption: "Sign in to your music server.", when: "external", aliases: "login account" },
  "password": { page: "server", title: "Password", caption: "Sign in to your music server.", when: "external", aliases: "login account" },
  "navigation-style": { page: "navigation", title: "Navigation style", caption: "Choose how tabs look.", when: "phone", aliases: "tabs bottom bar classic floating expressive glass deck" },
  "preamp": { page: "sound", title: "Preamp", caption: "Adjust equalizer gain.", when: "eqOn" },
  "import-autoeq": { page: "sound", title: "Import AutoEq", caption: "Load a headphone curve.", when: "eq", aliases: "equalizer headphones" },
  "reset-sound": { page: "sound", title: "Turn everything off", caption: "Reset sound controls." },
  "speed": { page: "sound", title: "Speed", caption: "Play songs faster or slower.", when: "speed", aliases: "tempo rate faster slower" },
  "pitch": { page: "sound", title: "Pitch", caption: "Shift the song up or down in semitones.", when: "transitions" },
  "crossfade": { page: "sound", title: "Crossfade", caption: "The end of a song fades into the start of the next.", when: "transitions", aliases: "blend mix fade" },
  "appearance": { page: "appearance", title: "Theme and colors", caption: "Choose the look of the app.", aliases: "dark mode light amoled oled palette" },
  "theme": { page: "appearance", title: "Theme", caption: "Choose a built-in theme.", aliases: "dark mode light amoled oled" },
  "player-style": { page: "appearance", title: "Player style", caption: "Choose the layout of the Now Playing screen.", when: "notTv", aliases: "player layout" },
  "accent": { page: "appearance", title: "Accent", caption: "Choose an accent or backlight color.", aliases: "colour backlight" },
  "background": { page: "appearance", title: "Background", caption: "Choose a background color.", aliases: "colour" },
  "backdrop": { page: "appearance", title: "Backdrop", caption: "Choose the background effect.", when: "effects" },
  "my-themes": { page: "appearance", title: "My themes", caption: "Save or import a custom theme.", aliases: "share" },
  "app-icon": { page: "app-icon", title: "App icon", caption: "Pick how Blednify looks on your home screen.", when: "appIcon", aliases: "launcher" },
  "backup-now": { page: "backup", title: "Library backup", caption: "Sync playlists, likes and listening stats.", when: "blednify" },
  "library-key": { page: "backup", title: "Library key", caption: "View or share your library key.", when: "hasKey" },
  "restore-backup": { page: "backup", title: "Restore a library", caption: "Open a backed-up library.", when: "backupConnected" },
  "network-storage": { page: "network-storage", title: "Network storage", caption: "Stream music from an SMB share or WebDAV folder.", when: "android", aliases: "nas samba nextcloud synology rclone" },
  "storage-used": { page: "downloads", title: "Storage used", caption: "See how much space downloads use." },
  "import-music": { page: "downloads", title: "Import music", caption: "Add audio files from this phone.", when: "picker" },
  "source-code": { page: "about", title: "Source code", caption: "Read the code on GitHub." },
  "licence": { page: "about", title: "Licence: AGPL-3.0", caption: "Free software. Read the full licence." },
  "demo-credits": { page: "about", title: "Demo music credits", caption: "Who made the songs on the demo server." },
  "your-stats": { page: "stats", title: "Your stats", caption: "Top songs, artists and your Encore." },
  "clear-history": { page: "stats", title: "Clear listening history", caption: "On this device, in the backup and on your other devices." },
  "disconnect": { page: "stats", title: "Disconnect", caption: "Remove the ListenBrainz token from this device.", when: "listenbrainz" },
  "cover-colors": { page: "appearance", title: "Colors from cover", caption: "Use the artwork palette on the player and album page.", when: "coverColors" },
  "lyric-line": { page: "appearance", title: "Lyric line and quality on the player", caption: "The line being sung and the file's format.", when: "classicPlayer" },
} satisfies Record<string, Setting>;

export type SettingId = keyof typeof SETTINGS;
// This is the entry point for localized titles, captions and aliases.
export const setting = (id: SettingId): Setting => SETTINGS[id];

export function searchSettings(query: string, visible: (entry: Setting) => boolean, pageName: (page: SearchPage) => string): SettingId[] {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return (Object.keys(SETTINGS) as SettingId[]).flatMap((id) => {
    const entry = setting(id);
    if (!visible(entry)) return [];
    const title = normalize(entry.title);
    const text = normalize([entry.title, entry.caption, entry.aliases, pageName(entry.page)].join(' '));
    return words.every((word) => text.includes(word))
      ? [{ id, score: Number(title === words.join(' ')) * 2 + words.reduce((score, word) => score + Number(title.includes(word)), 0) }]
      : [];
  }).sort((a, b) => b.score - a.score).map(({ id }) => id);
}

const normalize = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[-‐‑]/g, '');
