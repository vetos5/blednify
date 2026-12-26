import { router, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { browseGenres, browseYears } from '@/core/library-browse-pure';
import { EmptyState } from '@/ui/components/EmptyState';
import { BrowseGroups, BrowseScreen, useBrowseCatalog } from '@/ui/components/LibraryBrowse';
import { LibraryTrackList } from '@/ui/components/LibraryTrackList';
import { Loading } from '@/ui/components/Loading';
import { t } from '@/i18n';

export default function BrowseCategory() {
  const { kind, decade, group } = useLocalSearchParams<{ kind: string; decade?: string; group?: string }>();
  const { tracks, isLoading } = useBrowseCatalog();
  const { bottom } = useSafeAreaInsets();
  const genres = kind === 'genres';
  const byGenre = useMemo(() => genres ? browseGenres(tracks) : [], [tracks, genres]);
  const byDecade = useMemo(() => genres ? [] : browseYears(tracks), [tracks, genres]);
  const years = byDecade.find((d) => String(d.decade) === decade)?.years ?? [];
  const songs = genres ? byGenre.find((g) => g.name === group)?.tracks : years.find((y) => String(y.year) === group)?.tracks;
  const rows = genres
    ? byGenre.map((g) => ({ name: g.name, count: g.tracks.length }))
    : decade
      ? years.map((y) => ({ name: String(y.year), count: y.tracks.length }))
      : byDecade.map((d) => ({ name: d.decade + 's', count: d.years.length, unit: 'year' }));

  return (
    <BrowseScreen title={group ?? (genres ? t('Genres') : decade ? t('{decade}s', { decade }) : t('Years'))}>
      {group ? (
        <LibraryTrackList list="songs" tracks={songs ?? []} bottomInset={bottom} empty={
          isLoading ? <Loading /> : <EmptyState icon="musical-notes-outline" title={t('No songs')} />
        } />
      ) : (
        <BrowseGroups rows={rows} loading={isLoading} open={(name) => router.push({
          pathname: '/browse/[kind]',
          params: genres || decade ? { kind, decade, group: name } : { kind, decade: name.slice(0, -1) },
        })} />
      )}
    </BrowseScreen>
  );
}
