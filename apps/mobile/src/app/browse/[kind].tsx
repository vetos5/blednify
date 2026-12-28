import { router, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';

import { browseComposers, browseGenres, browseYears } from '@/core/library-browse-pure';
import { EmptyState } from '@/ui/components/EmptyState';
import { BrowseGroups, BrowseScreen, useBrowseCatalog, useBrowseInset } from '@/ui/components/LibraryBrowse';
import { LibraryTrackList } from '@/ui/components/LibraryTrackList';
import { Loading } from '@/ui/components/Loading';

export default function BrowseCategory() {
  const { kind, decade, group } = useLocalSearchParams<{ kind: string; decade?: string; group?: string }>();
  const { tracks, isLoading } = useBrowseCatalog();
  const bottom = useBrowseInset();
  const category = kind === 'composers' ? 'Composers' : kind === 'genres' ? 'Genres' : null;
  const groups = useMemo(() => {
    if (kind === 'composers') return browseComposers(tracks);
    return kind === 'genres' ? browseGenres(tracks) : [];
  }, [tracks, kind]);
  const byDecade = useMemo(() => category ? [] : browseYears(tracks), [tracks, category]);
  const years = byDecade.find((d) => String(d.decade) === decade)?.years ?? [];
  const songs = category ? groups.find((g) => g.name === group)?.tracks : years.find((y) => String(y.year) === group)?.tracks;
  const rows = category
    ? groups.map((g) => ({ name: g.name, count: g.tracks.length }))
    : decade
      ? years.map((y) => ({ name: String(y.year), count: y.tracks.length }))
      : byDecade.map((d) => ({ name: d.decade + 's', count: d.years.reduce((sum, y) => sum + y.tracks.length, 0) }));

  return (
    <BrowseScreen title={group ?? category ?? (decade ? decade + 's' : 'Years')}>
      {group ? (
        <LibraryTrackList list="songs" tracks={songs ?? []} bottomInset={bottom} empty={
          isLoading ? <Loading /> : <EmptyState icon="musical-notes-outline" title="No songs" />
        } />
      ) : (
        <BrowseGroups rows={rows} loading={isLoading} open={(name) => router.push({
          pathname: '/browse/[kind]',
          params: category || decade ? { kind, decade, group: name } : { kind, decade: name.slice(0, -1) },
        })} />
      )}
    </BrowseScreen>
  );
}
