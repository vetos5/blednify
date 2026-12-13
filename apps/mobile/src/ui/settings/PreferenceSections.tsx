import { fileStorageSupported, formatBytes, useLikedTracks, useSettings } from '@/core';
import { plural } from '@/ui/format';
import { Section, ToggleRow } from './parts';

/** Autoplay, and (on a Subsonic server) reporting plays. */
export function PlaybackSection() {
  const settings = useSettings();
  return (
    <Section title="Playback" icon="play-forward-outline">
      <ToggleRow
        title="Autoplay similar songs"
        caption="When what you play runs out, keep going with more by the same artist, then the same album, then the rest of your library."
        value={settings.autoplay}
        onChange={settings.setAutoplay}
      />
      {settings.serverKind === 'subsonic' ? (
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
