import { fileStorageSupported, useServerBase, useSettings } from '@/core';
import { router } from 'expo-router';
import { ListRow } from '@/ui/components/ListRow';
import { composerCredits } from '@/core/library-browse-pure';
import { BrowseIcon, BrowseScreen, useBrowseCatalog } from '@/ui/components/LibraryBrowse';

export default function BrowseIndex() {
  const { tracks } = useBrowseCatalog();
  const base = useServerBase();
  const { serverKind } = useSettings();
  return (
    <BrowseScreen title="Genres, years, folders">
      <ListRow leading={<BrowseIcon icon="musical-notes-outline" />} title="Genres" chevron onPress={() => router.push('/browse/genres')} />
      <ListRow leading={<BrowseIcon icon="time-outline" />} title="Years" subtitle="Browse by decade" chevron onPress={() => router.push('/browse/years')} />
      {tracks.some((track) => composerCredits(track).length > 0) ? (
        <ListRow leading={<BrowseIcon icon="pencil-outline" />} title="Composers" chevron onPress={() => router.push('/browse/composers')} />
      ) : null}
      {fileStorageSupported ? <ListRow leading={<BrowseIcon icon="folder-outline" />} title="Device folders" chevron onPress={() => router.push("/browse/folders")} /> : null}
      {base && serverKind === "blednify" ? <ListRow leading={<BrowseIcon icon="folder-open-outline" />} title="Server folders" chevron onPress={() => router.push({ pathname: "/browse/folders", params: { source: "server" } })} /> : null}
    </BrowseScreen>
  );
}
