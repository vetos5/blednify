import { setting, type SettingId } from './registry-pure';
import { Platform } from 'react-native';
import { useStore } from 'zustand';

import { defaultMobileQuality, fileStorageSupported, formatBytes, gainSupported, ignoresMediaVolume, LOUDNESS_OPTIONS, NORM_OPTIONS, QUALITY_OPTIONS, flavorStore, skipAheadNote, useLikedTracks, useSettings, type StreamQuality } from '@/core';
import { plural } from '@/ui/format';
import { ChoiceRow, NoteRow, Section, ToggleRow } from './parts';
import { t } from '@/i18n';

/** A title, what it does, and the four quality steps. */
function QualityRow({ setting, caption, value, onChange }: { setting: SettingId; caption: string; value: StreamQuality; onChange(v: StreamQuality): void }) {
  return <ChoiceRow setting={setting} caption={caption} options={QUALITY_OPTIONS} value={value} onChange={onChange} />;
}

/** Safari on iPhone/iPad ignores the media element's volume; the web app then sets levels through Web Audio, unless that is missing too. */
const normalizationUnavailable = Platform.OS === 'web' && !gainSupported;
/** On the iPhone the level goes through Web Audio, which only takes songs from the address the web app is served from. */
const normalizationOwnServerOnly = Platform.OS === 'web' && typeof navigator !== 'undefined' && ignoresMediaVolume(navigator.userAgent, navigator.maxTouchPoints);

/** Streaming quality, volume, autoplay, and (on a Navidrome or Jellyfin server) reporting plays. */
export function PlaybackSection() {
  const settings = useSettings();
  const web = Platform.OS === 'web';
  // The saved Subsonic server's type, as state: it arrives a moment after Save, when the ping answers.
  const flavor = useStore(flavorStore, (s) => s.flavor);
  const byOffset = useStore(flavorStore, (s) => s.byOffset);
  const note = skipAheadNote(settings.serverKind, Platform.OS === 'android', flavor, byOffset);
  return (
    <>
    <Section setting="streaming-quality" icon="cellular-outline">
      {web ? (
        <QualityRow
          setting="streaming-quality-web"
          caption={`${setting('streaming-quality-web').caption}${note}`}
          value={settings.streamQualityWeb}
          onChange={(v) => settings.setQuality('streamQualityWeb', v)}
        />
      ) : (
        <>
          <QualityRow
            setting="on-wi-fi"
            caption={`${setting('on-wi-fi').caption}${note}`}
            value={settings.streamQualityWifi}
            onChange={(v) => settings.setQuality('streamQualityWifi', v)}
          />
          <QualityRow
            setting="on-mobile-data"
            caption={`${setting('on-mobile-data').caption}${note}`}
            value={settings.streamQualityMobile ?? defaultMobileQuality(settings.serverKind, byOffset)}
            onChange={(v) => settings.setQuality('streamQualityMobile', v)}
          />
        </>
      )}
    </Section>
    <Section setting="volume" icon="volume-high">
      {normalizationUnavailable ? (
        <NoteRow
          title={t('Volume normalisation')}
          caption={t("Not available in this browser: it doesn't let a web page change the volume (and has no Web Audio to do it another way), which normalisation, Loudness and the sleep timer's fade all need. The Android app has them.")}
        />
      ) : (
        <>
          <ChoiceRow
            setting="volume-normalisation"
            caption={`${setting('volume-normalisation').caption}${normalizationOwnServerOnly ? ` ${t('On the iPhone this covers songs from the server that hosts this web app; songs streamed from a Navidrome or Jellyfin at another address play at their own level.')}` : ''}`}
            options={NORM_OPTIONS}
            value={settings.normalization}
            onChange={settings.setNormalization}
          />
          {settings.normalization !== 'off' ? (
            <ChoiceRow
              setting="loudness"
              options={LOUDNESS_OPTIONS}
              value={settings.loudness}
              onChange={settings.setLoudness}
            />
          ) : null}
        </>
      )}
    </Section>
    <Section setting="queue" icon="queue-list">
      <ToggleRow
        setting="autoplay-similar-songs"
        value={settings.autoplay}
        onChange={settings.setAutoplay}
      />
      {settings.serverKind !== 'blednify' ? (
        <ToggleRow
          setting="report-plays-to-the-server"
          value={settings.reportPlays}
          onChange={settings.setReportPlays}
        />
      ) : null}
    </Section>
    </>
  );
}

/** Wi-Fi only and liked-song downloads. Not shown where the app can't keep files (web). */
export function DownloadsSection() {
  const settings = useSettings();
  if (!fileStorageSupported) return null;
  return (
    <Section>
      <ToggleRow
        setting="download-on-wi-fi-only"
        value={settings.downloadOnWifiOnly}
        onChange={settings.setDownloadOnWifiOnly}
      />
      <QualityRow
        setting="download-quality"
        caption={
          settings.serverKind === 'blednify'
            ? t("What new downloads are made at. Smaller files use less storage; the song's quality then shows what's on this phone. Songs already downloaded stay as they are.")
            : t("What new downloads are made at. Your server converts them as they download (as MP3, so they skip like any file), and a song it already has at that quality or lower stays as it is. The song's quality then shows what's on this phone. Songs already downloaded stay as they are.")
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
  const songs = plural(missing.length, 'song');
  const what = bytes ? t('{songs}, about {size}', { songs, size: formatBytes(bytes) }) : songs;
  const left = missing.length
    ? ` ${value ? t('Still to download: {what}.', { what }) : t('That’s {what}.', { what })}`
    : liked.length && value
      ? ` ${t('All of them are on this phone.')}`
      : '';
  return (
    <ToggleRow
      setting="download-liked-songs"
      caption={`${setting('download-liked-songs').caption}${left}`}
      value={value}
      onChange={onChange}
    />
  );
}

export function LyricsSection() {
  const settings = useSettings();
  return (
    <Section setting="lyrics" icon="text-outline">
      <ToggleRow
        setting="find-lyrics-online"
        value={settings.lyricsOnline}
        onChange={settings.setLyricsOnline}
      />
    </Section>
  );
}
