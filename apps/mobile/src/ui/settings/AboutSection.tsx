import { Image } from 'expo-image';
import { Linking, View } from 'react-native';
import Constants from 'expo-constants';

import { appIconById, appIconSupported, fileStorageSupported, formatBytes, useAppIcon, useDownloads, useThemePref } from '@/core';
import { importMusic } from '@/ui/actions';
import { BrandMark } from '@/ui/components/BrandMark';
import { ListRow } from '@/ui/components/ListRow';
import { Text } from '@/ui/components/Text';
import { plural } from '@/ui/format';
import { nav } from '@/ui/nav';
import { presetById } from '@/ui/theme';
import { RowIcon, SettingsCard } from './parts';
import { useSettingsStyles } from './styles';

const SUPPORT_URL = 'https://vetos5.github.io/blednify/#support';
const SOURCE_URL = 'https://github.com/vetos5/blednify';

/** Appearance, app icon, storage, importing and the donation link. */
export function AppSection() {
  const styles = useSettingsStyles();
  const { bytesUsed, completedCount } = useDownloads();
  const theme = useThemePref();
  const appIcon = useAppIcon();
  const themeLabel = presetById(theme.preset).name + (theme.accent || theme.background ? ' · custom colors' : '');
  return (
    <SettingsCard>
      <ListRow leading={<RowIcon name="color-palette-outline" />} title="Appearance" subtitle={themeLabel} chevron onPress={nav.appearance} />
      {appIconSupported ? (
        <ListRow
          leading={<Image source={appIconById(appIcon).image} style={styles.rowAppIcon} />}
          title="App icon"
          subtitle={appIconById(appIcon).name}
          chevron
          onPress={nav.appIcon}
        />
      ) : null}
      {fileStorageSupported ? (
        <>
          <ListRow
            leading={<RowIcon name="folder-outline" />}
            title="Storage used"
            subtitle={`${formatBytes(bytesUsed)} · ${plural(completedCount, 'download')}`}
            chevron
            onPress={nav.downloads}
          />
          <ListRow
            leading={<RowIcon name="add-circle-outline" />}
            title="Import music"
            subtitle="Add audio files from this phone"
            chevron
            onPress={importMusic}
          />
        </>
      ) : null}
      <ListRow
        leading={<RowIcon name="heart-outline" />}
        title="Support Blednify"
        subtitle="Free, no ads. Donations keep it going"
        chevron
        onPress={() => void Linking.openURL(SUPPORT_URL)}
      />
    </SettingsCard>
  );
}

/** Source code, licence, demo credits, and the version line. */
export function AboutSection() {
  const styles = useSettingsStyles();
  const version = Constants.expoConfig?.version ?? '—';
  return (
    <>
      <SettingsCard>
        <ListRow
          leading={<RowIcon name="open-outline" />}
          title="Source code"
          subtitle="github.com/vetos5/blednify"
          chevron
          onPress={() => void Linking.openURL(SOURCE_URL)}
        />
        <ListRow
          leading={<RowIcon name="information-circle-outline" />}
          title="Licence: AGPL-3.0"
          subtitle="Free software. Read the full licence"
          chevron
          onPress={() => void Linking.openURL(`${SOURCE_URL}/blob/main/LICENSE`)}
        />
        <ListRow
          leading={<RowIcon name="musical-notes-outline" />}
          title="Demo music credits"
          subtitle="Who made the songs on the demo server"
          chevron
          onPress={() => void Linking.openURL(`${SOURCE_URL}/blob/main/docs/demo/CREDITS.md`)}
        />
      </SettingsCard>

      <View style={styles.about}>
        <BrandMark size={64} />
        <Text variant="subheading">Blednify</Text>
        <Text variant="caption">Version {version}</Text>
        <Text variant="caption" style={styles.centerText}>
          No ads. No tracking. No accounts.{'\n'}Your music stays on your server and your phone.
        </Text>
      </View>
    </>
  );
}
