import { useState } from 'react';
import { SearchField, SearchResults } from '@/ui/settings/SettingsSearch';
import { setting } from '@/ui/settings/registry-pure';
import { Image } from 'expo-image';
import { Linking } from 'react-native';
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
import { resolvePreset, themeLabel } from '@/ui/theme';
import { t, tn } from '@/i18n';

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
    <SettingsScroll title={t('Settings')}>
      <SearchField query={query} onChange={setQuery} />
      {query.trim() ? <SearchResults query={query} /> : <>
      <SettingsCard>
        <PageRow page="server" icon="server-outline" subtitle={connectionLabel(conn.state, conn.trackCount, { downloads: fileStorageSupported, login: kind !== 'blednify' })} />
      </SettingsCard>
      <SettingsCard>
        <ListRow
          leading={<RowIcon name="color-palette-outline" />}
          title={setting('appearance').title}
          subtitle={themeLabel(resolvePreset(theme)) + (customColors ? ` · ${t('custom colors')}` : '')}
          chevron
          onPress={nav.appearance}
        />
        {hasNavigation ? <PageRow page="navigation" icon="phone-portrait-outline" subtitle={wide ? t('Effects, vibration') : t('{style} · effects, vibration', { style: navName ? t(navName) : '' })} /> : null}
        {appIconSupported ? (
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
        <PageRow page="playback" icon="play-outline" subtitle={t('Streaming quality, volume, autoplay, lyrics')} />
        <PageRow page="sound" icon="options-outline" subtitle={soundSummary(sound, soundSupport)} />
        {fileStorageSupported ? <PageRow page="downloads" icon="arrow-down-circle-outline" subtitle={t('{size} used · quality, Wi-Fi, import', { size: formatBytes(bytesUsed) })} /> : null}
        <PageRow page="stats" icon="trending-up" subtitle={t('Listening history, ListenBrainz')} />
      </SettingsCard>
      {kind === 'blednify' ? (
        <SettingsCard>
          <PageRow page="backup" icon="key-outline" subtitle={t('Playlists and likes, library key, restore')} />
          <PageRow page="admin" icon="shield-checkmark-outline" subtitle={held > 0 ? tn('{count} song missing · review', '{count} songs missing · review', held) : t('Upload music, import playlists, rescan')} />
        </SettingsCard>
      ) : null}
      <SettingsCard>
        <ListRow
          leading={<RowIcon name="heart-outline" />}
          title={t('Support Blednify')}
          subtitle={t('Free, no ads. Donations keep it going')}
          chevron
          onPress={() => void Linking.openURL(SUPPORT_URL)}
        />
        <PageRow page="about" icon="information-circle-outline" subtitle={t('Version {version} · source code, licence', { version: Constants.expoConfig?.version ?? '—' })} />
      </SettingsCard>
      </>}
    </SettingsScroll>
  );
}

function PageRow({ page, icon, subtitle }: { page: SettingsPage; icon: IconName; subtitle: string }) {
  return <ListRow leading={<RowIcon name={icon} />} title={t(SETTINGS_PAGES[page])} subtitle={subtitle} chevron onPress={() => nav.settingsPage(page)} />;
}
