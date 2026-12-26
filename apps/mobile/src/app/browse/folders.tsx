import { FlashList } from '@shopify/flash-list';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useFolders } from '@/core/library-folders';
import { EmptyState } from '@/ui/components/EmptyState';
import { BrowseIcon, BrowseScreen } from '@/ui/components/LibraryBrowse';
import { LibraryTrackList } from '@/ui/components/LibraryTrackList';
import { ListRow } from '@/ui/components/ListRow';
import { Loading } from '@/ui/components/Loading';
import { PrimaryButton } from '@/ui/components/PrimaryButton';
import { plural } from '@/ui/format';
import { space } from '@/ui/theme';
import { t } from '@/i18n';

export default function BrowseFolders() {
  const { source, path = '', songs } = useLocalSearchParams<{ source?: string; path?: string; songs?: 'yes' }>();
  const server = source === 'server';
  const { bottom } = useSafeAreaInsets();
  const { folders, tracks, isLoading, isError, retry } = useFolders(server, path);
  const title = path.split('/').at(-1) || (server ? t('Server folders') : t('Device folders'));
  const empty = isLoading ? <Loading /> : isError ? (
    <EmptyState icon="folder-open-outline" title={t('Could not load folders')}>
      <PrimaryButton label={t('Try again')} onPress={retry} />
    </EmptyState>
  ) : <EmptyState icon="folder-open-outline" title={t('No songs in this folder')} />;

  return (
    <BrowseScreen title={title}>
      {songs || !folders.length ? (
        <LibraryTrackList list="songs" tracks={tracks} bottomInset={bottom} empty={empty} />
      ) : (
        <FlashList
          data={folders}
          keyExtractor={(row) => row.name}
          contentContainerStyle={{ paddingBottom: bottom + space.xl }}
          ListHeaderComponent={tracks.length ? (
            <ListRow leading={<BrowseIcon icon="musical-notes-outline" />} title={t('Songs here')} subtitle={plural(tracks.length, 'song')} chevron onPress={() => router.push({
              pathname: '/browse/folders', params: { source, path, songs: 'yes' },
            })} />
          ) : null}
          renderItem={({ item }) => <ListRow leading={<BrowseIcon icon="folder-outline" />} title={item.name} chevron onPress={() => router.push({
            pathname: '/browse/folders', params: { source, path: path ? path + '/' + item.name : item.name },
          })} />}
        />
      )}
    </BrowseScreen>
  );
}
