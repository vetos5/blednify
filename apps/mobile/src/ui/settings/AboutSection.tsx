import { SearchTarget } from '@/ui/settings/SearchTarget';
import { setting } from '@/ui/settings/registry-pure';
import { Linking, View } from 'react-native';
import Constants from 'expo-constants';

import { fileStorageSupported, formatBytes, useDownloads } from '@/core';
import { importMusic } from '@/ui/actions';
import { BrandMark } from '@/ui/components/BrandMark';
import { ListRow } from '@/ui/components/ListRow';
import { Text } from '@/ui/components/Text';
import { plural } from '@/ui/format';
import { nav } from '@/ui/nav';
import { RowIcon, SettingsCard } from './parts';
import { useSettingsStyles } from './styles';
import { t } from '@/i18n';

export const SUPPORT_URL = 'https://vetos5.github.io/blednify/#support';
const SOURCE_URL = 'https://github.com/vetos5/blednify';
const SOCIALS = [
  { title: 'Instagram', handle: '@blednify', url: 'https://www.instagram.com/blednify/' },
  { title: 'X', handle: '@blednify', url: 'https://x.com/blednify' },
  { title: 'Mastodon', handle: '@blednify@mastodon.social', url: 'https://mastodon.social/@blednify' },
] as const;

/** What the app keeps on this phone, and adding files from it. */
export function StorageCard() {
  const { bytesUsed, completedCount } = useDownloads();
  if (!fileStorageSupported) return null;
  return (
    <SettingsCard>
      <SearchTarget id="storage-used">
        <ListRow
          leading={<RowIcon name="folder-outline" />}
          title={setting('storage-used').title}
          subtitle={`${formatBytes(bytesUsed)} · ${plural(completedCount, 'download')}`}
          chevron
          onPress={nav.downloads}
        />
      </SearchTarget>
      <SearchTarget id="import-music"><ListRow leading={<RowIcon name="add-circle-outline" />} title={setting('import-music').title} subtitle={t('Add audio files from this phone')} chevron onPress={importMusic} /></SearchTarget>
    </SettingsCard>
  );
}

/** Source code, licence, demo credits, social accounts, and the version line. */
export function AboutSection() {
  const styles = useSettingsStyles();
  const version = Constants.expoConfig?.version ?? '—';
  return (
    <>
      <SettingsCard>
        <SearchTarget id="source-code">
          <ListRow
            leading={<RowIcon name="open-outline" />}
            title={setting('source-code').title}
            subtitle="github.com/vetos5/blednify"
            chevron
            onPress={() => void Linking.openURL(SOURCE_URL)}
          />
        </SearchTarget>
        <SearchTarget id="licence">
          <ListRow
            leading={<RowIcon name="information-circle-outline" />}
            title={setting('licence').title}
            subtitle={t('Free software. Read the full licence')}
            chevron
            onPress={() => void Linking.openURL(`${SOURCE_URL}/blob/main/LICENSE`)}
          />
        </SearchTarget>
        <SearchTarget id="demo-credits">
          <ListRow
            leading={<RowIcon name="musical-notes-outline" />}
            title={setting('demo-credits').title}
            subtitle={t('Who made the songs on the demo server')}
            chevron
            onPress={() => void Linking.openURL(`${SOURCE_URL}/blob/main/docs/demo/CREDITS.md`)}
          />
        </SearchTarget>
      </SettingsCard>

      <SettingsCard>
        {SOCIALS.map(({ title, handle, url }) => (
          <ListRow
            key={title}
            leading={<RowIcon name="open-outline" />}
            title={title}
            subtitle={handle}
            chevron
            onPress={() => void Linking.openURL(url)}
          />
        ))}
      </SettingsCard>

      <View style={styles.about}>
        <BrandMark size={64} />
        <Text variant="subheading">Blednify</Text>
        <Text variant="caption">{t('Version {version}', { version })}</Text>
        <Text variant="caption" style={styles.centerText}>
          {t('No ads. No tracking. No accounts.')}{'\n'}
          {t('Your music stays on your server and your phone.')}
        </Text>
      </View>
    </>
  );
}
