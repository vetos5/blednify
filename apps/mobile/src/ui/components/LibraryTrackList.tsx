import { FlashList } from '@shopify/flash-list';
import { useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { Platform, View } from 'react-native';

import { player, type AppTrack } from '@/core';
import { useGlassPills } from '@/ui/chrome';
import { haptics } from '@/ui/haptics';
import { useGutter, useIsWide } from '@/ui/layout';
import { filterTracks, sortTracks, type TrackSort } from '@/ui/list-sort';
import { onGlassListScroll } from '@/ui/scroll-glass';
import { makeStyles, space } from '@/ui/theme';
import { EmptyState } from './EmptyState';
import { IconButton } from './IconButton';
import { ListSortButton, useListSort } from './ListSortButton';
import { SelectionScope } from './SelectionScope';
import { Text } from './Text';
import { onTrackMore } from './TrackActions';
import { TrackRow, TrackTableHeader } from './TrackRow';
import { FilterField, FILTER_FROM } from './LibraryFilterField';

type SortOption = { key: TrackSort; label: string };
const TRACK_SORTS: Record<string, SortOption[]> = {
  songs: [
    { key: 'title', label: 'Title' },
    { key: 'artist', label: 'Artist' },
    { key: 'album', label: 'Album' },
    { key: 'added', label: 'Recently added' },
  ],
  liked: [
    { key: 'default', label: 'Recently liked' },
    { key: 'title', label: 'Title' },
    { key: 'artist', label: 'Artist' },
    { key: 'album', label: 'Album' },
  ],
  recents: [
    { key: 'default', label: 'Recently played' },
    { key: 'title', label: 'Title' },
    { key: 'artist', label: 'Artist' },
  ],
  downloaded: [
    { key: 'default', label: 'Recently downloaded' },
    { key: 'title', label: 'Title' },
    { key: 'artist', label: 'Artist' },
    { key: 'album', label: 'Album' },
  ],
  device: [
    { key: 'default', label: 'Recently imported' },
    { key: 'title', label: 'Title' },
    { key: 'artist', label: 'Artist' },
    { key: 'album', label: 'Album' },
  ],
};

/** Lists long enough to want a filter box. */


export function LibraryTrackList({ list, tracks, empty, extra, bottomInset }: { list: keyof typeof TRACK_SORTS; tracks: AppTrack[]; empty: ReactElement; extra?: ReactNode; bottomInset: number }) {
  const styles = useStyles();

  const glass = useGlassPills();
  const wide = useIsWide();
  const gutter = useGutter();
  const options = TRACK_SORTS[list]!;
  const [sort, setSort] = useListSort(`tracks.${list}`, options, options[0]!.key);
  const [query, setQuery] = useState('');
  const filtering = tracks.length >= FILTER_FROM ? query : '';
  const ordered = useMemo(() => sortTracks(tracks, sort), [tracks, sort]);
  const shown = useMemo(() => [...filterTracks(ordered, filtering)], [ordered, filtering]);
  const play = (index: number) => {
    haptics.tap();
    player.playTracks(shown, index);
  };
  return (
    <SelectionScope tracks={shown}>
    <FlashList
      data={shown}
      onScroll={Platform.OS === 'android' && glass ? onGlassListScroll : undefined}
      keyExtractor={(t) => t.key}
      contentContainerStyle={{ paddingBottom: space.xl + bottomInset }}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      ListEmptyComponent={tracks.length ? <EmptyState icon="search" title="No matches" message={`Nothing here matches “${filtering.trim()}”.`} /> : empty}
      ListHeaderComponent={
        tracks.length > 0 ? (
          <>
            {tracks.length >= FILTER_FROM ? (
              <FilterField value={query} onChange={setQuery} placeholder={`Find in ${tracks.length} ${tracks.length === 1 ? 'song' : 'songs'}`} />
            ) : null}
            <View style={[styles.playRow, wide && { paddingHorizontal: gutter }]}>
              <Text variant="caption" style={styles.flex}>
                {filtering.trim() ? `${shown.length} of ${tracks.length}` : tracks.length} {tracks.length === 1 ? 'song' : 'songs'}
              </Text>
              {extra}
              <ListSortButton options={options} value={sort} onChange={setSort} />
              <IconButton
                icon="shuffle"
                label="Shuffle"
                variant="filled"
                haptic
                disabled={!shown.length}
                onPress={() => player.playTracks(shown, undefined, { shuffle: true })}
              />
              <IconButton
                icon="play"
                label="Play all"
                variant="accent"
                haptic
                size={22}
                diameter={48}
                disabled={!shown.length}
                onPress={() => player.playTracks(shown, 0)}
              />
            </View>
            <TrackTableHeader album />
          </>
        ) : null
      }
      renderItem={({ item, index }) => <TrackRow track={item} index={index} onPress={play} onMore={onTrackMore} subtitle="artist-album" />}
    />
    </SelectionScope>
  );
}

const useStyles = makeStyles(() => ({
  flex: { flex: 1 },
  playRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingLeft: space.lg, paddingRight: space.md, paddingVertical: space.sm },
}));
