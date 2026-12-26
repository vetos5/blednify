import { router } from 'expo-router';
import { ListRow } from '@/ui/components/ListRow';
import { BrowseScreen } from '@/ui/components/LibraryBrowse';

export default function BrowseIndex() {
  return (
    <BrowseScreen title="Browse library">
      <ListRow title="Genres" chevron onPress={() => router.push('/browse/genres')} />
      <ListRow title="Years" subtitle="Browse by decade" chevron onPress={() => router.push('/browse/years')} />
    </BrowseScreen>
  );
}
