import { FlashList } from '@shopify/flash-list';
import { useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { Platform, View } from 'react-native';

import { useGlassPills } from '@/ui/chrome';
import { onGlassListScroll } from '@/ui/scroll-glass';

import { player, type AppTrack } from '@/core';
import { haptics } from '@/ui/haptics';
import { useGutter, useIsWide } from '@/ui/layout';
import { filterTracks, sortTracks, type TrackSort } from '@/ui/list-sort';
import { makeStyles, space } from '@/ui/theme';
import { EmptyState } from './EmptyState';
import { IconButton } from './IconButton';
import { ListSortButton, useListSort } from './ListSortButton';
import { SelectionScope } from './SelectionScope';
import { Text } from './Text';
import { onTrackMore } from './TrackActions';
import { TrackRow, TrackTableHeader } from './TrackRow';
import { FilterField, FILTER_FROM } from './LibraryFilterField';
import { msg, t, tn } from '@/i18n';

type SortOption = { key: TrackSort; label: string };
const TRACK_SORTS: Record<string, SortOption[]> = {
  songs: [
    { key: 'title', label: msg('Title') },
    { key: 'artist', label: msg('Artist') },
    { key: 'album', label: msg('Album') },
    { key: 'added', label: msg('Recently added') },
  ],
  liked: [
    { key: 'default', label: msg('Recently liked') },
    { key: 'title', label: msg('Title') },
    { key: 'artist', label: msg('Artist') },
    { key: 'album', label: msg('Album') },
  ],
  recents: [
    { key: 'default', label: msg('Recently played') },
    { key: 'title', label: msg('Title') },
    { key: 'artist', label: msg('Artist') },
  ],
  downloaded: [
    { key: 'default', label: msg('Recently downloaded') },
    { key: 'title', label: msg('Title') },
    { key: 'artist', label: msg('Artist') },
    { key: 'album', label: msg('Album') },
  ],
  device: [
    { key: 'default', label: msg('Recently imported') },
    { key: 'title', label: msg('Title') },
    { key: 'artist', label: msg('Artist') },
    { key: 'album', label: msg('Album') },
  ],
};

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
      ListEmptyComponent={tracks.length ? <EmptyState icon="search" title={t('No matches')} message={t('Nothing here matches “{query}”.', { query: filtering.trim() })} /> : empty}
      ListHeaderComponent={
        tracks.length > 0 ? (
          <>
            {tracks.length >= FILTER_FROM ? (
              <FilterField value={query} onChange={setQuery} placeholder={tn('Find in {count} song', 'Find in {count} songs', tracks.length)} />
            ) : null}
            <View style={[styles.playRow, wide && { paddingHorizontal: gutter }]}>
              <Text variant="caption" style={styles.flex}>
                {filtering.trim()
                  ? tn('{shown} of {total} song', '{shown} of {total} songs', tracks.length, { shown: shown.length, total: tracks.length })
                  : tn('{total} song', '{total} songs', tracks.length, { total: tracks.length })}
              </Text>
              {extra}
              <ListSortButton options={options} value={sort} onChange={setSort} />
              <IconButton
                icon="shuffle"
                label={t('Shuffle')}
                variant="filled"
                haptic
                disabled={!shown.length}
                onPress={() => player.playTracks(shown, undefined, { shuffle: true })}
              />
              <IconButton
                icon="play"
                label={t('Play all')}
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
