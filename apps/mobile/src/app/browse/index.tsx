import { fileStorageSupported, useServerBase, useSettings } from '@/core';
import { router } from 'expo-router';
import { ListRow } from '@/ui/components/ListRow';
import { BrowseScreen } from '@/ui/components/LibraryBrowse';

export default function BrowseIndex() {
  const base = useServerBase();
  const { serverKind } = useSettings();
  return (
    <BrowseScreen title="Browse library">
      <ListRow title="Genres" chevron onPress={() => router.push('/browse/genres')} />
      <ListRow title="Years" subtitle="Browse by decade" chevron onPress={() => router.push('/browse/years')} />
      {fileStorageSupported ? <ListRow title="Device folders" chevron onPress={() => router.push("/browse/folders")} /> : null}
      {base && serverKind === "blednify" ? <ListRow title="Server folders" chevron onPress={() => router.push({ pathname: "/browse/folders", params: { source: "server" } })} /> : null}
    </BrowseScreen>
  );
}
