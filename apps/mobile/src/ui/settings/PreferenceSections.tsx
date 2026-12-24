import { Platform } from 'react-native';
import { useStore } from 'zustand';

import { defaultMobileQuality, fileStorageSupported, formatBytes, gainSupported, ignoresMediaVolume, LOUDNESS_OPTIONS, NORM_OPTIONS, QUALITY_OPTIONS, flavorStore, skipAheadNote, useLikedTracks, useSettings, setSwipeHaptics, useSwipeHaptics, type StreamQuality } from '@/core';
import { plural } from '@/ui/format';
import { useIsWide } from '@/ui/layout';
import { isIosWeb } from '@/ui/platform';
import { draftKindStore } from './draft-kind';
import { ChoiceRow, NoteRow, Section, ToggleRow } from './parts';

/** A title, what it does, and the four quality steps. */
function QualityRow({ title, caption, value, onChange }: { title: string; caption: string; value: StreamQuality; onChange(v: StreamQuality): void }) {
  return <ChoiceRow title={title} caption={caption} options={QUALITY_OPTIONS} value={value} onChange={onChange} />;
}

/** Safari on iPhone/iPad ignores the media element's volume; the web app then sets levels through Web Audio, unless that is missing too. */
const normalizationUnavailable = Platform.OS === 'web' && !gainSupported;
/** On the iPhone the level goes through Web Audio, which only takes songs from the address the web app is served from. */
const normalizationOwnServerOnly = Platform.OS === 'web' && typeof navigator !== 'undefined' && ignoresMediaVolume(navigator.userAgent, navigator.maxTouchPoints);

const QUALITY_HELP = 'Original plays the file as it is. High is 256 kbps, Normal 160 and Low 96. Songs already at or below that stay as they are. A change applies from the next song.';

/** Streaming quality, autoplay, and (on a Navidrome or Jellyfin server) reporting plays. */
export function PlaybackSection() {
  const settings = useSettings();
  const web = Platform.OS === 'web';
  // The tab selected in the Server section above, saved or not: the note follows it at once.
  const draftKind = useStore(draftKindStore, (s) => s.kind);
  const kind = draftKind ?? settings.serverKind;
  // The saved Subsonic server's type, as state: it arrives a moment after Save, when the ping answers.
  const flavor = useStore(flavorStore, (s) => s.flavor);
  const byOffset = useStore(flavorStore, (s) => s.byOffset);
  // What the saved Subsonic server said it is only describes it while the Navidrome tab shows that server.
  const note = skipAheadNote(kind, Platform.OS === 'android', kind === settings.serverKind ? flavor : undefined, byOffset);
  return (
    <Section title="Playback" icon="play-forward-outline">
      {web ? (
        <QualityRow
          title="Streaming quality"
          caption={`${QUALITY_HELP} Browsers can't tell mobile data from Wi-Fi, so this is one choice.${note}`}
          value={settings.streamQualityWeb}
          onChange={(v) => settings.setQuality('streamQualityWeb', v)}
        />
      ) : (
        <>
          <QualityRow
            title="Streaming quality on Wi-Fi"
            caption={`${QUALITY_HELP}${note}`}
            value={settings.streamQualityWifi}
            onChange={(v) => settings.setQuality('streamQualityWifi', v)}
          />
          <QualityRow
            title="Streaming quality on mobile data"
            caption={`Used whenever the phone isn't on Wi-Fi or wired. Lower quality uses less data.${note}`}
            value={settings.streamQualityMobile ?? defaultMobileQuality(settings.serverKind, byOffset)}
            onChange={(v) => settings.setQuality('streamQualityMobile', v)}
          />
        </>
      )}
      {normalizationUnavailable ? (
        <NoteRow
          title="Volume normalisation"
          caption="Not available in this browser: it doesn't let a web page change the volume (and has no Web Audio to do it another way), which normalisation, Loudness and the sleep timer's fade all need. The Android app has them."
        />
      ) : (
        <>
          <ChoiceRow
            title="Volume normalisation"
            caption={`Evens out loud and quiet songs using the ReplayGain tags in your files, so you don't reach for the volume. Song levels every song on its own; Album keeps an album's own dynamics; Auto uses Album when an album plays in order and Song otherwise. Songs without tags play as they are, and nothing is ever amplified, so quiet songs stay quiet.${normalizationOwnServerOnly ? ' On the iPhone this covers songs from the server that hosts this web app; songs streamed from a Navidrome or Jellyfin at another address play at their own level.' : ''}`}
            options={NORM_OPTIONS}
            value={settings.normalization}
            onChange={settings.setNormalization}
          />
          {settings.normalization !== 'off' ? (
            <ChoiceRow
              title="Loudness"
              caption="How loud normalised songs play. Quiet follows the tags exactly; Standard (+2 dB) and Loud (+4 dB) cut loud songs less, so normalised playback doesn't sound quiet next to other apps. Nothing is amplified past the file's own level and nothing clips."
              options={LOUDNESS_OPTIONS}
              value={settings.loudness}
              onChange={settings.setLoudness}
            />
          ) : null}
        </>
      )}
      <ToggleRow
        title="Autoplay similar songs"
        caption="When what you play runs out, keep going with more by the same artist, then the same album, then the rest of your library."
        value={settings.autoplay}
        onChange={settings.setAutoplay}
      />
      {settings.serverKind !== 'blednify' ? (
        <ToggleRow
          title="Report plays to the server"
          caption="Shows what's playing on the server and counts your plays there (and on Last.fm or ListenBrainz, if the server sends them on). Likes sync either way."
          value={settings.reportPlays}
          onChange={settings.setReportPlays}
        />
      ) : null}
    </Section>
  );
}

/** Wi-Fi only and liked-song downloads. Not shown where the app can't keep files (web). */
export function DownloadsSection() {
  const settings = useSettings();
  if (!fileStorageSupported) return null;
  return (
    <Section title="Downloads" icon="arrow-down-circle-outline">
      <ToggleRow
        title="Download on Wi-Fi only"
        caption="Pause downloads on mobile data."
        value={settings.downloadOnWifiOnly}
        onChange={settings.setDownloadOnWifiOnly}
      />
      <QualityRow
        title="Download quality"
        caption={
          settings.serverKind === 'blednify'
            ? "What new downloads are made at. Smaller files use less storage; the song's quality then shows what's on this phone. Songs already downloaded stay as they are."
            : "What new downloads are made at. Your server converts them as they download (as MP3, so they skip like any file), and a song it already has at that quality or lower stays as it is. The song's quality then shows what's on this phone. Songs already downloaded stay as they are."
        }
        value={settings.downloadQuality}
        onChange={(v) => settings.setQuality('downloadQuality', v)}
      />
      <LikedDownloadsRow value={settings.downloadLiked} onChange={settings.setDownloadLiked} />
    </Section>
  );
}

/** "Download liked songs", with what it would still fetch. */
function LikedDownloadsRow({ value, onChange }: { value: boolean; onChange(v: boolean): void }) {
  const liked = useLikedTracks();
  const missing = liked.filter((t) => t.origin === 'remote' && !t.localUri);
  const bytes = missing.reduce((sum, t) => sum + (t.sizeBytes || 0), 0);
  const left = missing.length
    ? ` ${value ? 'Still to download' : 'That’s'} ${plural(missing.length, 'song')}${bytes ? `, about ${formatBytes(bytes)}` : ''}.`
    : liked.length && value
      ? ' All of them are on this phone.'
      : '';
  return (
    <ToggleRow
      title="Download liked songs"
      caption={`Keeps every song you like on this phone, so it plays without a connection.${left}`}
      value={value}
      onChange={onChange}
    />
  );
}

export function LyricsSection() {
  const settings = useSettings();
  return (
    <Section title="Lyrics" icon="text-outline">
      <ToggleRow
        title="Find lyrics online"
        caption="Sends the title and artist of songs imported to this phone to LRCLIB (lrclib.net) to find their lyrics. Server songs use the server’s lookup."
        value={settings.lyricsOnline}
        onChange={settings.setLyricsOnline}
      />
    </Section>
  );
}

/** The tick on swipes. Not shown where nothing is swiped (the wide layout) or nothing can vibrate (Safari on iPhone and iPad). */
export function VibrationSection() {
  const on = useSwipeHaptics();
  const wide = useIsWide();
  if (wide || isIosWeb) return null;
  return (
    <Section title="Vibration" icon="phone-portrait-outline">
      <ToggleRow title="Vibrate on swipe" caption="A light tick when you swipe between tabs or swipe the mini player to skip a song." value={on} onChange={setSwipeHaptics} />
    </Section>
  );
}
