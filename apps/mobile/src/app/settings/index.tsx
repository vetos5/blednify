import { networkStorageSupported } from '@/core/sources/runtime';
import { useState } from 'react';
import { SearchField, SearchResults } from '@/ui/settings/SettingsSearch';
import { setting } from '@/ui/settings/registry-pure';
import { Image } from 'expo-image';
import Constants from 'expo-constants';

import {
  appIconById,
  appIconSupported,
  connectionLabel,
  fileStorageSupported,
  formatBytes,
  useAdminInfo,
  useAppIcon,
  useConnection,
  useDownloads,
  useLite,
  useNavStyle,
  soundSummary,
  useServerKind,
  useSound,
  useSoundSupport,
  useThemePref,
} from '@/core';
import { navStyleShown } from '@/ui/chrome-geometry';
import { ListRow } from '@/ui/components/ListRow';
import { plural } from '@/ui/format';
import { useIsWide } from '@/ui/layout';
import { nav } from '@/ui/nav';
import { SUPPORT_URL } from '@/ui/settings/AboutSection';
import { NAV_STYLES, useHasNavigationPage } from '@/ui/settings/NavigationSection';
import { SETTINGS_PAGES, type SettingsPage } from '@/ui/settings/pages';
import { RowIcon, SettingsCard, SettingsScroll } from '@/ui/settings/parts';
import { useSettingsStyles } from '@/ui/settings/styles';
import type { IconName } from '@/ui/components/Icon';
import { resolvePreset } from '@/ui/theme';
import { hasFilePicker, isTv } from '@/ui/tv/tv';
import { openLink } from '@/ui/tv/open-link';

/** The Settings menu: one row per page, each saying what is on it. The pages are in [page].tsx. */
export default function SettingsScreen() {
  const [query, setQuery] = useState('');
  const styles = useSettingsStyles();
  const conn = useConnection();
  const kind = useServerKind();
  const theme = useThemePref();
  const appIcon = useAppIcon();
  const navStyle = navStyleShown(useNavStyle(), useLite());
  const hasNavigation = useHasNavigationPage();
  const wide = useIsWide();
  const { bytesUsed } = useDownloads();
  const held = useAdminInfo()?.held ?? 0;
  const navName = NAV_STYLES.find((n) => n.id === navStyle)?.name;
  const customColors = !!theme.accent || !!theme.background;
  const sound = useSound((s) => s);
  const soundSupport = useSoundSupport();

  return (
    <SettingsScroll title="Settings">
      <SearchField query={query} onChange={setQuery} />
      {query.trim() ? <SearchResults query={query} /> : <>
      <SettingsCard>
        <PageRow page="server" icon="server-outline" subtitle={connectionLabel(conn.state, conn.trackCount, { downloads: fileStorageSupported, login: kind !== 'blednify' })} />
        {networkStorageSupported ? <PageRow page="network-storage" icon="folder-open-outline" subtitle="Music from a NAS or computer" /> : null}
      </SettingsCard>
      <SettingsCard>
        <ListRow
          leading={<RowIcon name="color-palette-outline" />}
          title={setting('appearance').title}
          subtitle={resolvePreset(theme).name + (customColors ? ' · custom colors' : '')}
          chevron
          onPress={nav.appearance}
        />
        {hasNavigation ? <PageRow page="navigation" icon="phone-portrait-outline" subtitle={isTv ? 'Effects' : wide ? 'Effects, vibration' : `${navName} · effects, vibration`} /> : null}
        {appIconSupported && !isTv ? (
          <ListRow
            leading={<Image source={appIconById(appIcon).image} style={styles.rowAppIcon} />}
            title={setting('app-icon').title}
            subtitle={appIconById(appIcon).name}
            chevron
            onPress={nav.appIcon}
          />
        ) : null}
      </SettingsCard>
      <SettingsCard>
        <PageRow page="playback" icon="play-outline" subtitle="Streaming quality, volume, autoplay, lyrics" />
        <PageRow page="sound" icon="options-outline" subtitle={soundSummary(sound, soundSupport)} />
        {fileStorageSupported ? <PageRow page="downloads" icon="arrow-down-circle-outline" subtitle={`${formatBytes(bytesUsed)} used · ${isTv ? 'quality' : 'quality, Wi-Fi, import'}`} /> : null}
        <PageRow page="stats" icon="trending-up" subtitle={isTv ? 'Listening history, ListenBrainz' : 'Listening history, ListenBrainz, Discord'} />
      </SettingsCard>
      {kind === 'blednify' ? (
        <SettingsCard>
          <PageRow page="backup" icon="key-outline" subtitle="Playlists and likes, library key, restore" />
          <PageRow page="admin" icon="shield-checkmark-outline" subtitle={held > 0 ? `${plural(held, 'song')} missing · review` : hasFilePicker ? 'Upload music, import playlists, rescan' : 'Import playlists, rescan'} />
        </SettingsCard>
      ) : null}
      <SettingsCard>
        <ListRow
          leading={<RowIcon name="heart-outline" />}
          title="Support Blednify"
          subtitle="Free, no ads. Donations keep it going"
          chevron
          onPress={() => openLink(SUPPORT_URL)}
        />
        <PageRow page="about" icon="information-circle-outline" subtitle={`Version ${Constants.expoConfig?.version ?? '—'} · source code, licence`} />
      </SettingsCard>
      </>}
    </SettingsScroll>
  );
}

function PageRow({ page, icon, subtitle }: { page: SettingsPage; icon: IconName; subtitle: string }) {
  return <ListRow leading={<RowIcon name={icon} />} title={SETTINGS_PAGES[page]} subtitle={subtitle} chevron onPress={() => nav.settingsPage(page)} />;
}
