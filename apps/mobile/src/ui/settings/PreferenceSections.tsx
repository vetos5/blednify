import { setting, type SettingId } from './registry-pure';
import { useState } from 'react';
import { Platform } from 'react-native';
import { useStore } from 'zustand';

import { defaultMobileQuality, fileStorageSupported, formatBytes, gainSupported, ignoresMediaVolume, LOUDNESS_OPTIONS, NORM_OPTIONS, QUALITY_OPTIONS, flavorStore, skipAheadNote, useLikedTracks, useSettings, type StreamQuality } from '@/core';
import { autoCheckFolderEnabled, folderImportSupported, rememberedFolder, setAutoCheckFolder } from '@/core/import/folder';
import { plural } from '@/ui/format';
import { DEVICE, forDevice, isTv } from '@/ui/tv/tv';
import { ChoiceRow, NoteRow, Section, ToggleRow } from './parts';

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
          {/* A TV is on Wi-Fi or a cable: there is no mobile data to plan for. */}
          {isTv ? null : (
            <QualityRow
              setting="on-mobile-data"
              caption={`${setting('on-mobile-data').caption}${note}`}
              value={settings.streamQualityMobile ?? defaultMobileQuality(settings.serverKind, byOffset)}
              onChange={(v) => settings.setQuality('streamQualityMobile', v)}
            />
          )}
        </>
      )}
    </Section>
    <Section setting="volume" icon="volume-high">
      {normalizationUnavailable ? (
        <NoteRow
          title="Volume normalisation"
          caption="Not available in this browser: it doesn't let a web page change the volume (and has no Web Audio to do it another way), which normalisation, Loudness and the sleep timer's fade all need. The Android app has them."
        />
      ) : (
        <>
          <ChoiceRow
            setting="volume-normalisation"
            caption={`${setting('volume-normalisation').caption}${normalizationOwnServerOnly ? ' On the iPhone this covers songs from the server that hosts this web app; songs streamed from a Navidrome or Jellyfin at another address play at their own level.' : ''}`}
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
      {isTv ? null : (
        <ToggleRow
          setting="download-on-wi-fi-only"
          value={settings.downloadOnWifiOnly}
          onChange={settings.setDownloadOnWifiOnly}
        />
      )}
      <QualityRow
        setting="download-quality"
        caption={
          settings.serverKind === 'blednify'
            ? `What new downloads are made at. Smaller files use less storage; the song's quality then shows what's on this ${DEVICE}. Songs already downloaded stay as they are.`
            : `What new downloads are made at. Your server converts them as they download (as MP3, so they skip like any file), and a song it already has at that quality or lower stays as it is. The song's quality then shows what's on this ${DEVICE}. Songs already downloaded stay as they are.`
        }
        value={settings.downloadQuality}
        onChange={(v) => settings.setQuality('downloadQuality', v)}
      />
      <LikedDownloadsRow value={settings.downloadLiked} onChange={settings.setDownloadLiked} />
      <CheckFolderRow />
    </Section>
  );
}

/** Only once a folder has been imported from. */
function CheckFolderRow() {
  const [on, setOn] = useState(autoCheckFolderEnabled);
  if (!folderImportSupported || !rememberedFolder()) return null;
  return (
    <ToggleRow
      setting="check-folder"
      value={on}
      onChange={(v) => {
        setAutoCheckFolder(v);
        setOn(v);
      }}
    />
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
      ? ` All of them are on this ${DEVICE}.`
      : '';
  return (
    <ToggleRow
      setting="download-liked-songs"
      caption={`${forDevice(setting('download-liked-songs').caption)}${left}`}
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
      {settings.lyricsOnline ? (
        <ToggleRow setting="amll-lyrics" value={settings.lyricsAmll} onChange={settings.setLyricsAmll} />
      ) : null}
    </Section>
  );
}
