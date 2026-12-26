import { fileStorageSupported, useServerBase, useSettings } from '@/core';
import { router } from 'expo-router';
import { ListRow } from '@/ui/components/ListRow';
import { BrowseIcon, BrowseScreen } from '@/ui/components/LibraryBrowse';
import { t } from '@/i18n';

export default function BrowseIndex() {
  const base = useServerBase();
  const { serverKind } = useSettings();
  return (
    <BrowseScreen title={t('Browse library')}>
      <ListRow leading={<BrowseIcon icon="musical-notes-outline" />} title={t('Genres')} chevron onPress={() => router.push('/browse/genres')} />
      <ListRow leading={<BrowseIcon icon="time-outline" />} title={t('Years')} subtitle={t('Browse by decade')} chevron onPress={() => router.push('/browse/years')} />
      {fileStorageSupported ? <ListRow leading={<BrowseIcon icon="folder-outline" />} title={t('Device folders')} chevron onPress={() => router.push("/browse/folders")} /> : null}
      {base && serverKind === "blednify" ? <ListRow leading={<BrowseIcon icon="folder-open-outline" />} title={t('Server folders')} chevron onPress={() => router.push({ pathname: "/browse/folders", params: { source: "server" } })} /> : null}
    </BrowseScreen>
  );
}
