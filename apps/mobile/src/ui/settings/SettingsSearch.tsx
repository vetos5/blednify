import { hasUsbSound } from '@/core/usb-sound';
import { router } from 'expo-router';
import { Platform, Pressable, TextInput, View } from 'react-native';

import { appIconSupported, fileStorageSupported, gainSupported, useLibrarySync, useLite, useSettings, useSound, useSoundSupport, useThemePref } from '@/core';
import { folderImportSupported, rememberedFolder } from '@/core/import/folder';
import { useListenBrainz } from '@/core/listenbrainz-sync';
import { Icon } from '@/ui/components/Icon';
import { ListRow } from '@/ui/components/ListRow';
import { Text } from '@/ui/components/Text';
import { useIsWide } from '@/ui/layout';
import { isIosWeb } from '@/ui/platform';
import { useColors } from '@/ui/theme';
import { hasFilePicker, isTv } from '@/ui/tv/tv';
import { SETTINGS_PAGES } from './pages';
import { SettingsCard } from './parts';
import { searchSettings, setting, type Visibility } from './registry-pure';
import { useSettingsStyles } from './styles';

export function SearchField({ query, onChange }: { query: string; onChange: (query: string) => void }) {
  const s = useSettingsStyles();
  const c = useColors();
  return (
    <View collapsable={!isTv} style={s.searchField}>
      <Icon name="search-outline" size={20} color={c.textSecondary} />
      <TextInput
        disableFullscreenUI
        accessibilityLabel="Search settings"
        autoCorrect={false}
        autoCapitalize="none"
        placeholder="Search settings"
        placeholderTextColor={c.textSecondary}
        value={query}
        onChangeText={onChange}
        returnKeyType="search"
        style={s.searchInput}
      />
      {query ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={8} onPress={() => onChange('')}>
          <Icon name="close-circle-outline" size={20} color={c.textSecondary} />
        </Pressable>
      ) : null}
    </View>
  );
}

const pageName = (page: ReturnType<typeof setting>['page']) =>
  page === 'appearance' || page === 'app-icon' ? setting(page).title : SETTINGS_PAGES[page];

export function SearchResults({ query }: { query: string }) {
  const styles = useSettingsStyles();
  const silver = useColors().silver;
  const theme = useThemePref();
  const settings = useSettings();
  const support = useSoundSupport();
  const sound = useSound((s) => s);
  const wide = useIsWide();
  const lite = useLite();
  const lb = useListenBrainz();
  const sync = useLibrarySync();
  const android = Platform.OS === 'android';
  const web = Platform.OS === 'web';
  const blednify = settings.serverKind === 'blednify';
  const gain = !web || gainSupported;
  const show: Record<Visibility, boolean> = {
    native: !web, web, android, usb: hasUsbSound, phone: !wide && !isTv, mascot: !wide && !lite && !isTv,
    vibration: (android && !isTv) || (!wide && !isIosWeb && !isTv), picker: hasFilePicker,
    eq: !support.eq, eqOn: !support.eq && sound.eqOn, spatial: !support.spatial,
    folder: folderImportSupported && !!rememberedFolder(),
    speed: !support.speed, transitions: !support.androidOnly, gapless: !support.androidOnly && !!sound.crossfadeSec,
    gain, loudness: gain && settings.normalization !== 'off',
    external: !blednify, blednify, discord: blednify && !isTv, listenbrainz: !!lb.user, listenbrainzOff: !lb.user,
    admin: settings.adminMode, upload: settings.adminMode && fileStorageSupported && hasFilePicker,
    effects: !lite, notTv: !isTv, cellular: !web && !isTv, classicPlayer: !isTv && !silver && (!theme.playerStyle || theme.playerStyle === 'classic'),
    coverColors: !silver, backupConnected: blednify && !!settings.serverUrl, appIcon: appIconSupported && !isTv, hasKey: blednify && !!settings.serverUrl && !!sync.key,
  };
  const results = searchSettings(query, ({ page, when }) =>
    (blednify || (page !== 'admin' && page !== 'backup')) && (page !== 'downloads' || fileStorageSupported) &&
    (page !== 'navigation' || !wide || android) && (!when || show[when]), pageName);
  if (!results.length) return (
    <View style={styles.about} accessibilityLiveRegion="polite">
      <Text variant="subheading">No settings found</Text>
      <Text variant="caption">Try a different word.</Text>
    </View>
  );
  return (
    <SettingsCard>
      {results.map((id) => {
        const { page, title } = setting(id);
        return <ListRow key={id} title={title} subtitle={pageName(page)} chevron onPress={() => {
          const params = { setting: id, visit: String(Date.now()) };
          if (page === 'appearance') router.push({ pathname: '/appearance', params });
          else if (page === 'app-icon') router.push({ pathname: '/app-icon', params });
          else router.push({ pathname: '/settings/[page]', params: { ...params, page } });
        }} />;
      })}
    </SettingsCard>
  );
}
