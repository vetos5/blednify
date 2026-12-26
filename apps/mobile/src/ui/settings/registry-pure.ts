import { SETTINGS_PAGES, type SettingsPage } from './pages';
import { language, msg, t } from '@/i18n';

type SearchPage = SettingsPage | 'appearance' | 'app-icon';

export type Visibility = 'native' | 'web' | 'android' | 'phone' | 'mascot' | 'vibration' | 'eq' | 'eqOn' | 'spatial' | 'speed' | 'transitions' | 'gapless' | 'gain' | 'loudness' | 'external' | 'blednify' | 'listenbrainz' | 'admin' | 'upload' | 'listenbrainzOff' | 'effects' | 'appIcon' | 'hasKey' | 'backupConnected' | 'classicPlayer' | 'coverColors';

type Setting = {
  page: SearchPage;
  title: string;
  caption: string;
  when?: Visibility;
  aliases?: string;
};

const QUALITY_CAPTION = 'Original plays the file as it is. High is 256 kbps, Normal 160 and Low 96. Songs already at or below that stay as they are. A change applies from the next song.';

export const SETTINGS = {
  "streaming-quality": { page: "playback", title: msg('Streaming quality'), caption: msg('Choose how much data streaming uses.'), when: "native", aliases: "bitrate audio sound" },
  "streaming-quality-web": { page: "playback", title: msg('Streaming quality'), caption: `${QUALITY_CAPTION} Browsers can't tell mobile data from Wi-Fi, so this is one choice.`, when: "web", aliases: "bitrate original high normal low audio sound" },
  "on-wi-fi": { page: "playback", title: msg('On Wi-Fi'), caption: QUALITY_CAPTION, when: "native", aliases: "wifi wireless" },
  "on-mobile-data": { page: "playback", title: msg('On mobile data'), caption: msg("Used whenever the phone isn't on Wi-Fi or wired. Lower quality uses less data."), when: "native" },
  "volume": { page: "playback", title: msg('Volume'), caption: "" },
  "volume-normalisation": { page: "playback", title: msg('Volume normalisation'), caption: msg("Evens out loud and quiet songs using the ReplayGain tags in your files. Song levels every song on its own, Album keeps an album's own dynamics, Auto picks between them. Songs without tags play as they are."), when: "gain", aliases: "normalization replaygain quiet loud" },
  "loudness": { page: "playback", title: msg('Loudness'), caption: msg('How loud normalised songs play. Quiet follows the tags exactly; Standard and Loud cut loud songs less. Nothing clips.'), when: "loudness" },
  "queue": { page: "playback", title: msg('Queue'), caption: "" },
  "autoplay-similar-songs": { page: "playback", title: msg('Autoplay similar songs'), caption: msg('When what you play runs out, keep going with more by the same artist, then the same album, then the rest of your library.'), aliases: "queue recommendations continuous" },
  "report-plays-to-the-server": { page: "playback", title: msg('Report plays to the server'), caption: msg("Shows what's playing on the server and counts your plays there (and on Last.fm or ListenBrainz, if the server sends them on). Likes sync either way."), when: "external", aliases: "scrobble last fm" },
  "download-on-wi-fi-only": { page: "downloads", title: msg('Download on Wi-Fi only'), caption: msg('Pause downloads on mobile data.'), aliases: "wifi wireless" },
  "download-quality": { page: "downloads", title: msg('Download quality'), caption: msg('Choose the quality of new downloads.') },
  "download-liked-songs": { page: "downloads", title: msg('Download liked songs'), caption: msg('Keeps every song you like on this phone, so it plays without a connection.') },
  "lyrics": { page: "playback", title: msg('Lyrics'), caption: "", aliases: "words subtitles" },
  "find-lyrics-online": { page: "playback", title: msg('Find lyrics online'), caption: msg('Sends the title and artist of songs imported to this phone to LRCLIB (lrclib.net) to find their lyrics. Server songs use the server’s lookup.') },
  "between-songs": { page: "sound", title: msg('Between songs'), caption: "", when: "transitions" },
  "equalizer": { page: "sound", title: msg('Equalizer'), caption: msg('Ten bands, presets and AutoEq headphone curves'), when: "eq", aliases: "eq bass treble headphones" },
  "spatial-sound": { page: "sound", title: msg('Spatial sound'), caption: msg('Widens stereo songs and eases hard left and right mixes, on any headphones. Multichannel and Dolby Atmos files are left as they are.'), when: "spatial", aliases: "stereo surround widen" },
  "speed-and-pitch": { page: "sound", title: msg('Speed and pitch'), caption: "", when: "speed" },
  "keep-pitch": { page: "sound", title: msg('Keep pitch'), caption: msg('A faster or slower song stays in tune. Off, it sounds like tape.'), when: "speed" },
  "keep-albums-gapless": { page: "sound", title: msg('Keep albums gapless'), caption: msg('Songs of one album in album order are not mixed.'), when: "gapless" },
  "skip-silence": { page: "sound", title: msg('Skip silence'), caption: msg('Jumps over silent parts inside and between songs.'), when: "transitions" },
  "listening-stats": { page: "stats", title: msg('Listening stats'), caption: "" },
  "keep-listening-stats": { page: "stats", title: msg('Keep listening stats'), caption: msg('Keeps daily play totals for your stats and Encore, never when each song played. The server backup is encrypted with your library key, so the server can’t read it.') },
  "listenbrainz": { page: "stats", title: msg('ListenBrainz'), caption: "", aliases: "scrobble" },
  "listenbrainz-token": { page: "stats", title: msg('ListenBrainz token'), caption: msg('Connect your account to send your listens.'), when: "listenbrainzOff", aliases: "scrobble connect login" },
  "send-listens-to-listenbrainz": { page: "stats", title: msg('Send listens to ListenBrainz'), caption: msg('Send your listening activity to ListenBrainz.'), when: "listenbrainz" },
  "fewer-effects": { page: "navigation", title: msg('Fewer effects'), caption: msg('For slower phones: no blur, shadows, backdrops or tiny Bled. Expressive navigation needs the blur, so it becomes Floating.'), when: "android", aliases: "performance animations low end speed" },
  "tiny-bled": { page: "navigation", title: msg('Tiny Bled'), caption: msg('Sits on the mini player, with any theme. Pick her up or poke her.'), when: "mascot" },
  "vibration": { page: "navigation", title: msg('Vibration'), caption: msg('Light ticks on buttons, swipes and tabs. Off means the app never vibrates.'), when: "vibration" },
  "admin-mode": { page: "admin", title: msg('Admin mode'), caption: msg('Upload music to your server and manage its library.'), when: "blednify" },
  "admin-token": { page: "admin", title: msg('Admin token'), caption: msg('The server’s ADMIN_TOKEN, for uploads, deletes and rescans.'), when: "admin", aliases: "password key" },
  "upload-music": { page: "admin", title: msg('Upload music'), caption: msg('Send audio files from this phone to the server.'), when: "upload" },
  "import-playlist": { page: "admin", title: msg('Import playlist'), caption: msg('Copy a Spotify, SoundCloud or YouTube playlist to the server.'), when: "admin" },
  "duplicate-artists": { page: "admin", title: msg('Duplicate artists'), caption: msg('Merge artists written differently.'), when: "admin", aliases: "merge" },
  "rescan-library": { page: "admin", title: msg('Rescan server library'), caption: msg('Pick up files added to the music folder, or review missing songs.'), when: "admin", aliases: "refresh scan missing" },
  "server-type": { page: "server", title: msg('Server type'), caption: msg('Blednify, Navidrome, Subsonic or Jellyfin') },
  "server-address": { page: "server", title: msg('Server address'), caption: msg('Where your music server is'), aliases: "url host connection" },
  "home-address": { page: "server", title: msg('Address at home'), caption: msg('A second address of the same server, used while you’re on your home network. Save it while you’re there.'), when: "native", aliases: "lan wifi local away public ip http" },
  "access-token": { page: "server", title: msg('Access token'), caption: msg('Authorizes this phone on your Blednify server.'), when: "blednify" },
  "username": { page: "server", title: msg('Username'), caption: msg('Sign in to your music server.'), when: "external", aliases: "login account" },
  "password": { page: "server", title: msg('Password'), caption: msg('Sign in to your music server.'), when: "external", aliases: "login account" },
  "navigation-style": { page: "navigation", title: msg('Navigation style'), caption: msg('Choose how tabs look.'), when: "phone", aliases: "tabs bottom bar classic floating expressive glass deck" },
  "preamp": { page: "sound", title: msg('Preamp'), caption: msg('Adjust equalizer gain.'), when: "eqOn" },
  "import-autoeq": { page: "sound", title: msg('Import AutoEq'), caption: msg('Load a headphone curve.'), when: "eq", aliases: "equalizer headphones" },
  "reset-sound": { page: "sound", title: msg('Turn everything off'), caption: msg('Reset sound controls.') },
  "speed": { page: "sound", title: msg('Speed'), caption: msg('Play songs faster or slower.'), when: "speed", aliases: "tempo rate faster slower" },
  "pitch": { page: "sound", title: msg('Pitch'), caption: msg('Shift the song up or down in semitones.'), when: "transitions" },
  "crossfade": { page: "sound", title: msg('Crossfade'), caption: msg('The end of a song fades into the start of the next.'), when: "transitions", aliases: "blend mix fade" },
  "appearance": { page: "appearance", title: msg('Theme and colors'), caption: msg('Choose the look of the app.'), aliases: "dark mode light amoled oled palette" },
  "language": { page: "appearance", title: msg("Language"), caption: msg("System follows the language of your device."), aliases: msg("language мова") },
  "theme": { page: "appearance", title: msg('Theme'), caption: msg('Choose a built-in theme.'), aliases: "dark mode light amoled oled" },
  "player-style": { page: "appearance", title: msg('Player style'), caption: msg('Choose the layout of the Now Playing screen.'), aliases: "player layout" },
  "accent": { page: "appearance", title: msg('Accent'), caption: msg('Choose an accent or backlight color.'), aliases: "colour backlight" },
  "background": { page: "appearance", title: msg('Background'), caption: msg('Choose a background color.'), aliases: "colour" },
  "backdrop": { page: "appearance", title: msg('Backdrop'), caption: msg('Choose the background effect.'), when: "effects" },
  "my-themes": { page: "appearance", title: msg('My themes'), caption: msg('Save or import a custom theme.'), aliases: "share" },
  "app-icon": { page: "app-icon", title: msg('App icon'), caption: msg('Pick how Blednify looks on your home screen.'), when: "appIcon", aliases: "launcher" },
  "backup-now": { page: "backup", title: msg('Library backup'), caption: msg('Sync playlists, likes and listening stats.'), when: "blednify" },
  "library-key": { page: "backup", title: msg('Library key'), caption: msg('View or share your library key.'), when: "hasKey" },
  "restore-backup": { page: "backup", title: msg('Restore a library'), caption: msg('Open a backed-up library.'), when: "backupConnected" },
  "storage-used": { page: "downloads", title: msg('Storage used'), caption: msg('See how much space downloads use.') },
  "import-music": { page: "downloads", title: msg('Import music'), caption: msg('Add audio files from this phone.') },
  "source-code": { page: "about", title: msg('Source code'), caption: msg('Read the code on GitHub.') },
  "licence": { page: "about", title: msg('Licence: AGPL-3.0'), caption: msg('Free software. Read the full licence.') },
  "demo-credits": { page: "about", title: msg('Demo music credits'), caption: msg('Who made the songs on the demo server.') },
  "your-stats": { page: "stats", title: msg('Your stats'), caption: msg('Top songs, artists and your Encore.') },
  "clear-history": { page: "stats", title: msg('Clear listening history'), caption: msg('On this device, in the backup and on your other devices.') },
  "disconnect": { page: "stats", title: msg('Disconnect'), caption: msg('Remove the ListenBrainz token from this device.'), when: "listenbrainz" },
  "cover-colors": { page: "appearance", title: msg('Colors from cover'), caption: msg('Use the artwork palette on the player and album page.'), when: "coverColors" },
  "lyric-line": { page: "appearance", title: msg('Lyric line and quality on the player'), caption: msg("The line being sung and the file's format."), when: "classicPlayer" },
} satisfies Record<string, Setting>;

const ENGLISH_PAGES: Record<SearchPage, string> = { ...SETTINGS_PAGES, appearance: SETTINGS.appearance.title, 'app-icon': SETTINGS['app-icon'].title };

export type SettingId = keyof typeof SETTINGS;
// This is the entry point for localized titles, captions and aliases.
export const setting = (id: SettingId): Setting => {
  const entry: Setting = SETTINGS[id];
  if (language() === 'en') return entry;
  return { ...entry, title: t(entry.title), caption: t(entry.caption), ...(entry.aliases ? { aliases: t(entry.aliases) } : null) };
};

export function searchSettings(query: string, visible: (entry: Setting) => boolean, pageName: (page: SearchPage) => string): SettingId[] {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return (Object.keys(SETTINGS) as SettingId[]).flatMap((id) => {
    const entry = setting(id);
    if (!visible(entry)) return [];
    // Rows are found in the language on screen and by their English words.
    const english: Setting = SETTINGS[id];
    const titles = [normalize(entry.title), normalize(english.title)];
    const text = normalize(
      [entry.title, entry.caption, entry.aliases, pageName(entry.page), english.title, english.caption, english.aliases, ENGLISH_PAGES[entry.page]].join(' '),
    );
    const score = (title: string) => Number(title === words.join(' ')) * 2 + words.reduce((n, word) => n + Number(title.includes(word)), 0);
    return words.every((word) => text.includes(word))
      ? [{ id, score: Math.max(...titles.map(score)) }]
      : [];
  }).sort((a, b) => b.score - a.score).map(({ id }) => id);
}

const normalize = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[-‐‑]/g, '');
