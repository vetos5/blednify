import { FlashList } from '@shopify/flash-list';
import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState, type ComponentRef, type ReactElement, type ReactNode } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  player,
  refreshServerLikes,
  useAllRemoteTracks,
  useLikedTracks,
  useLocalAlbums,
  useLocalArtists,
  useLocalTracks,
  usePlaylists,
  useRecentlyPlayed,
  useServerPlaylists,
  useRemoteAlbums,
  useRemoteArtists,
  useServerBase,
  useSettings,
  type AlbumView,
  type AppTrack,
  type ArtistView,
  type Unreachable,
  fileStorageSupported,
  unreachablePrefix,
  useConnection,
} from '@/core';
import { playlistRows } from '@/core/server-playlists-pure';
import { importMusic } from '@/ui/actions';
import { BlurScope } from '@/ui/chrome';
import { Backdrop } from '@/ui/components/Backdrop';
import { AlbumCard } from '@/ui/components/AlbumCard';
import { Chip } from '@/ui/components/Chip';
import { MetalTitleBar } from '@/ui/components/deck/parts';
import { EmptyState } from '@/ui/components/EmptyState';
import { Icon } from '@/ui/components/Icon';
import { IconButton } from '@/ui/components/IconButton';
import { ListRow } from '@/ui/components/ListRow';
import { ListSortButton, useListSort } from '@/ui/components/ListSortButton';
import { Loading } from '@/ui/components/Loading';
import { PlaylistArtwork } from '@/ui/components/PlaylistArtwork';
import { openPlaylistActions, openServerPlaylistActions, promptNewPlaylist, serverPlaylistSubtitle } from '@/ui/components/PlaylistActions';
import { PrimaryButton } from '@/ui/components/PrimaryButton';
import { SectionHeader } from '@/ui/components/SectionHeader';
import { ServerUnreachable } from '@/ui/components/ServerUnreachable';
import { Text } from '@/ui/components/Text';
import { SelectionScope } from '@/ui/components/SelectionScope';
import { onTrackMore } from '@/ui/components/TrackActions';
import { TrackRow, TrackTableHeader } from '@/ui/components/TrackRow';
import { artistCountLabel, artistUnit, plural } from '@/ui/format';
import { haptics } from '@/ui/haptics';
import { filterAlbums, filterTracks, sortAlbums, sortArtists, sortTracks, type AlbumSort, type ArtistSort, type TrackSort } from '@/ui/list-sort';
import { nav } from '@/ui/nav';
import { LibrarySectionRail, useLibraryInset, useLibrarySection } from '@/ui/components/LibrarySectionRail';
import { sectionsFor } from '@/ui/library-sections';
import { useGutter, useIsWide } from '@/ui/layout';
import { LCD_PALETTE, LcdScope, makeStyles, radius, space, useColors } from '@/ui/theme';

export default function LibraryScreen() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  // The route param is the single source of truth, so shortcuts (Home → Liked) always win over a stale chip.
  const { section: filter, select } = useLibrarySection();
  const wide = useIsWide();
  const gutter = useGutter();
  // The list the glass chip track blurs (see `BlurScope`); the rail is outside it.
  const listTarget = useRef<ComponentRef<typeof View>>(null);

  return (
    <View style={styles.flex}>
      <BlurScope target={listTarget} style={[styles.root, { paddingTop: insets.top + (wide ? space.xxl : space.md) }]}>
        <Backdrop />
        <View style={[styles.header, { paddingLeft: gutter, paddingRight: wide ? gutter : space.sm }]}>
          <Text variant="display" style={styles.flex}>
            Library
          </Text>
          <IconButton icon="trending-up" label="Your stats" onPress={nav.stats} />
          <IconButton icon="add" label="New playlist" size={26} onPress={promptNewPlaylist} />
          {fileStorageSupported ? <IconButton icon="folder-open-outline" label="Import music from device" onPress={importMusic} /> : null}
        </View>
        {wide ? (
          // The wide layout has no thumb to reach for: the chips stay under the title.
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.chipsScroll}
            contentContainerStyle={[styles.chips, { paddingHorizontal: gutter }]}>
            {sectionsFor(fileStorageSupported).map((f) => (
              <Chip key={f.key} label={f.label} selected={filter === f.key} onPress={() => select(f.key)} />
            ))}
          </ScrollView>
        ) : null}
        <LibraryPanel title={sectionsFor(fileStorageSupported).find((f) => f.key === filter)?.label ?? 'Library'}>
        {filter === 'playlists' ? <PlaylistsList /> : null}
        {filter === 'recents' ? <RecentsList /> : null}
        {filter === 'albums' ? <AlbumsGrid /> : null}
        {filter === 'artists' ? <ArtistsGrid /> : null}
        {filter === 'songs' ? <SongsList /> : null}
        {filter === 'liked' ? <LikedList /> : null}
        {filter === 'downloaded' ? <DownloadedList /> : null}
        {filter === 'device' ? <DeviceList /> : null}
        </LibraryPanel>
      </BlurScope>
      {wide ? null : <LibrarySectionRail section={filter} onSelect={select} blurTarget={listTarget} />}
    </View>
  );
}

/** Silver on a phone: the list is an LCD in a metal window, like a player's playlist editor. Every other look: just the list. */
function LibraryPanel({ title, children }: { title: string; children: ReactNode }) {
  const styles = useStyles();
  const silver = useColors().silver;
  const wide = useIsWide();
  if (!silver || wide) return children;
  return (
    <View style={styles.window}>
      <MetalTitleBar title={title} round="sides" />
      <View style={styles.windowEdge}>
        <View style={styles.windowMetal}>
          <View style={styles.lcd}>
            <LcdScope>{children}</LcdScope>
          </View>
        </View>
      </View>
    </View>
  );
}

function PlaylistsList() {
  const styles = useStyles();
  const chromeInset = useLibraryInset();
  const colors = useColors();
  const playlists = usePlaylists();
  const server = useServerPlaylists();
  const { adminMode, adminToken, subsonic } = useSettings();
  const admin = adminMode && !!adminToken;
  const items = useMemo(() => playlistRows(playlists, server), [playlists, server]);
  return (
    <FlashList
      data={items}
      keyExtractor={(item) => (item.type === 'heading' ? `h:${item.title}` : `${item.type}:${item.playlist.id}`)}
      getItemType={(item) => item.type}
      contentContainerStyle={{ paddingBottom: space.xl + chromeInset }}
      ListHeaderComponent={
        <>
          <ListRow
            leading={
              <View style={styles.newTile}>
                <Icon name="add" size={28} color={colors.accentText} />
              </View>
            }
            title="New playlist"
            onPress={promptNewPlaylist}
          />
          {admin ? (
            <ListRow
              leading={
                <View style={styles.newTile}>
                  <Icon name="playlist-import" size={26} color={colors.accentText} />
                </View>
              }
              title="Import playlist"
              subtitle="From a Spotify, SoundCloud or YouTube link"
              onPress={nav.importPlaylist}
            />
          ) : null}
        </>
      }
      ListEmptyComponent={<EmptyState icon="list" title="No playlists yet" message="Create one, then long-press any song to add it." />}
      renderItem={({ item }) => {
        if (item.type === 'heading')
          return (
            <View style={styles.groupHeading}>
              <SectionHeader title={item.title} />
            </View>
          );
        if (item.type === 'server') {
          const p = item.playlist;
          return (
            <ListRow
              leading={<PlaylistArtwork uris={p.artworkUris} name={p.name} size={56} />}
              title={p.name}
              subtitle={serverPlaylistSubtitle(p, subsonic?.user)}
              onPress={() => nav.serverPlaylist(p.id)}
              onLongPress={() => {
                haptics.press();
                openServerPlaylistActions(p, { user: subsonic?.user });
              }}
              onContextMenu={(anchor) => openServerPlaylistActions(p, { anchor, user: subsonic?.user })}
            />
          );
        }
        const p = item.playlist;
        return (
          <ListRow
            leading={<PlaylistArtwork uris={p.artworkUris} name={p.name} size={56} />}
            title={p.name}
            subtitle={`Playlist · ${p.trackCount} ${p.trackCount === 1 ? 'song' : 'songs'}`}
            onPress={() => nav.playlist(p.id)}
            onLongPress={() => {
              haptics.press();
              openPlaylistActions(p);
            }}
            onContextMenu={(anchor) => openPlaylistActions(p, { anchor })}
          />
        );
      }}
    />
  );
}

function AlbumsGrid() {
  const styles = useStyles();
  const chromeInset = useLibraryInset();
  const wide = useIsWide();
  // Wide layout: as many ~190px columns as the page column fits.
  const [pageW, setPageW] = useState(0);
  const columns = wide && pageW > 0 ? Math.max(3, Math.floor((pageW - 48) / 190)) : 2;
  const local = useLocalAlbums();
  const { albums: remote, isLoading, unreachable, refetch } = useRemoteAlbums();
  const albums = useMemo(() => {
    const seen = new Set<string>();
    const out: AlbumView[] = [];
    for (const a of [...local, ...remote]) {
      const k = `${a.origin}:${a.id}`;
      if (!seen.has(k)) {
        seen.add(k);
        out.push(a);
      }
    }
    return out;
  }, [local, remote]);
  const [sort, setSort] = useListSort<AlbumSort>('albums', ALBUM_SORTS, 'title');
  const [query, setQuery] = useState('');
  const filtering = albums.length >= FILTER_FROM ? query : ''; // a hidden filter box can't be cleared, so it must not apply
  const shown = useMemo(() => [...filterAlbums(sortAlbums(albums, sort), filtering)], [albums, sort, filtering]);
  return (
    // Measured outside the list: its own scrollbar must not change the column count (that looped).
    <View style={styles.flex} onLayout={(e) => setPageW(e.nativeEvent.layout.width)}>
    <FlashList
      key={columns}
      data={shown}
      numColumns={columns}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      keyExtractor={(a) => `${a.origin}:${a.id}`}
      contentContainerStyle={{ paddingHorizontal: wide ? space.xl : space.md, paddingBottom: space.xl + chromeInset }}
      ListHeaderComponent={
        <>
          {unreachable && albums.length > 0 ? <OfflineNote why={unreachable} what="albums" /> : null}
          {albums.length > 0 ? (
            <GridTools
              count={filtering.trim() ? `${shown.length} of ${albums.length} albums` : plural(albums.length, 'album')}
              filter={albums.length >= FILTER_FROM ? { value: query, onChange: setQuery, placeholder: `Find in ${albums.length} albums` } : undefined}
              sort={<ListSortButton options={ALBUM_SORTS} value={sort} onChange={setSort} />}
            />
          ) : null}
        </>
      }
      ListEmptyComponent={
        albums.length > 0 ? (
          <EmptyState icon="search" title="No matches" message={`No album matches “${filtering.trim()}”.`} />
        ) : isLoading ? (
          <Loading />
        ) : unreachable ? (
          <ServerUnreachable reason={unreachable} message="Albums from the server show up here once it’s back." retry={refetch} />
        ) : (
        <EmptyState
          icon="disc-outline"
          title="No albums yet"
          message={fileStorageSupported ? 'Import music or connect your server to see albums here.' : 'Connect your server to see albums here.'}>
          {fileStorageSupported ? <PrimaryButton label="Import music" icon="add" variant="surface" onPress={importMusic} /> : null}
        </EmptyState>
        )
      }
      renderItem={({ item }) => (
        <View style={styles.gridCell}>
          <AlbumCard
            title={item.title}
            subtitle={item.year ? `${item.artist} · ${item.year}` : item.artist}
            artworkUri={item.artworkUri}
            recyclingKey={`${item.origin}:${item.id}`}
            onPress={() => nav.album(item.id, item.origin)}
          />
        </View>
      )}
    />
    </View>
  );
}

function ArtistsGrid() {
  const styles = useStyles();
  const chromeInset = useLibraryInset();
  const wide = useIsWide();
  const [pageW, setPageW] = useState(0);
  const columns = wide && pageW > 0 ? Math.max(3, Math.floor((pageW - 48) / 190)) : 2;
  const local = useLocalArtists();
  const { artists: remote, isLoading, unreachable, refetch } = useRemoteArtists();
  const artists = useMemo(() => {
    const seen = new Set<string>();
    const out: ArtistView[] = [];
    for (const a of [...remote, ...local]) {
      const k = `${a.origin}:${a.id}`;
      if (!seen.has(k)) {
        seen.add(k);
        out.push(a);
      }
    }
    return out;
  }, [remote, local]);
  const [sort, setSort] = useListSort<ArtistSort>('artists', ARTIST_SORTS, 'name');
  const [query, setQuery] = useState('');
  const filtering = artists.length >= FILTER_FROM ? query : '';
  // One unit for every tile: a server that only counts albums makes the phone's artists say albums too.
  const unit = useMemo(() => artistUnit(remote), [remote]);
  const shown = useMemo(() => {
    const words = filtering.trim() ? foldName(filtering) : '';
    return [...sortArtists(words ? artists.filter((a) => foldName(a.name).includes(words)) : artists, sort, unit)];
  }, [artists, sort, filtering, unit]);
  // An artist both on the server and in imported files shows twice (they open different pages); say which is which.
  const onServer = useMemo(() => new Set(remote.map((a) => foldName(a.name))), [remote]);
  const offlineWithLocal = unreachable && artists.length > 0;
  return (
    <View style={styles.flex} onLayout={(e) => setPageW(e.nativeEvent.layout.width)}>
      <FlashList
        key={columns}
        data={shown}
        numColumns={columns}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        keyExtractor={(a) => `${a.origin}:${a.id}`}
        contentContainerStyle={{ paddingHorizontal: wide ? space.xl : space.md, paddingBottom: space.xl + chromeInset }}
        ListHeaderComponent={
          <>
            {offlineWithLocal ? <OfflineNote why={unreachable} what="artists" /> : null}
            {artists.length > 0 ? (
              <GridTools
                count={filtering.trim() ? `${shown.length} of ${artists.length} artists` : plural(artists.length, 'artist')}
                filter={artists.length >= FILTER_FROM ? { value: query, onChange: setQuery, placeholder: `Find in ${artists.length} artists` } : undefined}
                sort={<ListSortButton options={ARTIST_SORTS} value={sort} onChange={setSort} />}
              />
            ) : null}
          </>
        }
        ListEmptyComponent={
          artists.length > 0 ? (
            <EmptyState icon="search" title="No matches" message={`No artist matches “${filtering.trim()}”.`} />
          ) : isLoading ? (
            <Loading />
          ) : unreachable ? (
            <ServerUnreachable reason={unreachable} message="Artists from the server show up here once it’s back." retry={refetch} />
          ) : (
            <EmptyState
              icon="person-outline"
              title="No artists yet"
              message={fileStorageSupported ? 'Import music or connect your server to see artists here.' : 'Connect your server to see artists here.'}
            />
          )
        }
        renderItem={({ item }) => (
          <View style={styles.gridCell}>
            <AlbumCard
              title={item.name}
              subtitle={[artistCountLabel(item, unit), item.origin === 'local' && onServer.has(foldName(item.name)) ? 'on this phone' : '']
                .filter(Boolean)
                .join(' · ')}
              artworkUri={item.artworkUri}
              round
              recyclingKey={`${item.origin}:${item.id}`}
              onPress={() => nav.artist(item.id, item.origin)}
            />
          </View>
        )}
      />
    </View>
  );
}

const ALBUM_SORTS: { key: AlbumSort; label: string }[] = [
  { key: 'title', label: 'Title' },
  { key: 'artist', label: 'Artist' },
  { key: 'year', label: 'Newest first' },
];
const ARTIST_SORTS: { key: ArtistSort; label: string }[] = [
  { key: 'name', label: 'Name' },
  { key: 'songs', label: 'Most songs' },
];

/** Filter box and "N albums · sort" row above a grid. */
function GridTools({ count, filter, sort }: { count: string; filter?: { value: string; onChange: (v: string) => void; placeholder: string }; sort: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.gridTools}>
      {filter ? <FilterField {...filter} flush /> : null}
      <View style={styles.gridToolsRow}>
        <Text variant="caption" style={styles.flex}>
          {count}
        </Text>
        {sort}
      </View>
    </View>
  );
}

/** The note above this phone's albums or artists when the server's can't be shown. */
/**
 * Above the albums or artists still shown from this phone while the server's list can't be had. A refused token is
 * something the user can fix, so that note is a button into Settings, like the empty state's action.
 */
function OfflineNote({ why, what }: { why: Unreachable; what: string }) {
  const styles = useStyles();
  const colors = useColors();
  const { phoneOffline } = useConnection();
  if (why !== 'refused')
    return (
      <Text variant="caption" style={styles.gridNote}>
        {unreachablePrefix(why, phoneOffline)} · {what} on this phone
      </Text>
    );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Access token refused. Showing ${what} on this phone. Open Settings to fix the token.`}
      onPress={nav.settings}
      style={styles.gridNoteButton}>
      <Text variant="caption" style={styles.flex}>
        Access token refused · {what} on this phone
      </Text>
      <Text variant="caption" color={colors.accentText}>
        Fix in Settings
      </Text>
      <Icon name="chevron-forward" size={14} color={colors.accentText} />
    </Pressable>
  );
}

/** Case- and accent-insensitive artist name, to spot the same artist on the server and on this phone. */
const foldName = (name: string) =>
  name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase()
    .trim();

function RecentsList() {
  const tracks = useRecentlyPlayed(50);
  return (
    <TrackList
      list="recents"
      tracks={tracks}
      empty={<EmptyState icon="time-outline" title="No recently played songs" message="Songs you play will appear here." />}
    />
  );
}

function SongsList() {
  const hasServer = !!useServerBase();
  const { tracks, isLoading, unreachable, refetch } = useAllRemoteTracks();
  if (isLoading) return <Loading />;
  return (
    <TrackList
      list="songs"
      tracks={tracks}
      empty={
        !hasServer ? (
          <EmptyState icon="cloud-offline-outline" title="No server connected" message="Connect your server in Settings to browse its songs.">
            <PrimaryButton label="Open Settings" icon="settings-outline" variant="surface" onPress={nav.settings} />
          </EmptyState>
        ) : unreachable ? (
          <ServerUnreachable reason={unreachable} message="Its songs show up here once it’s back." retry={refetch} />
        ) : (
          <EmptyState icon="musical-notes-outline" title="No songs on the server" message="Add music to the server’s folder, or upload it in Admin mode." />
        )
      }
    />
  );
}

function LikedList() {
  const tracks = useLikedTracks();
  // A like made on another app of the same server (a star) shows up when this list comes into view (at most once a minute).
  useFocusEffect(useCallback(() => void refreshServerLikes(), []));
  return (
    <TrackList
      list="liked"
      tracks={tracks}
      empty={<EmptyState icon="heart-outline" title="Nothing liked yet" message="Tap the heart in the player to save songs here." />}
    />
  );
}

function DownloadedList() {
  const tracks = useLocalTracks().filter((t) => t.origin === 'remote');
  return (
    <TrackList
      list="downloaded"
      tracks={tracks}
      extra={<IconButton icon="settings-outline" label="Manage downloads" variant="filled" onPress={nav.downloads} />}
      empty={
        <EmptyState
          icon="arrow-down-circle-outline"
          title="No downloads"
          message="Download server songs to listen offline. Long-press a song or use the download button in the player."
        />
      }
    />
  );
}

function DeviceList() {
  const tracks = useLocalTracks().filter((t) => t.origin === 'local');
  return (
    <TrackList
      list="device"
      tracks={tracks}
      extra={<IconButton icon="add" label="Import music" variant="filled" onPress={importMusic} />}
      empty={
        <EmptyState
          icon="phone-portrait-outline"
          title="No music on this device"
          message="Import audio files from your phone. They stay on this phone.">
          <PrimaryButton label="Import music" icon="add" onPress={importMusic} />
        </EmptyState>
      }
    />
  );
}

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
const FILTER_FROM = 12;

function TrackList({ list, tracks, empty, extra }: { list: keyof typeof TRACK_SORTS; tracks: AppTrack[]; empty: ReactElement; extra?: ReactNode }) {
  const styles = useStyles();
  const chromeInset = useLibraryInset();
  const wide = useIsWide();
  const gutter = useGutter();
  const options = TRACK_SORTS[list]!;
  const [sort, setSort] = useListSort(`tracks.${list}`, options, options[0]!.key);
  const [query, setQuery] = useState('');
  const filtering = tracks.length >= FILTER_FROM ? query : '';
  const shown = useMemo(() => [...filterTracks(sortTracks(tracks, sort), filtering)], [tracks, sort, filtering]);
  const play = (index: number) => {
    haptics.tap();
    player.playTracks(shown, index);
  };
  return (
    <SelectionScope tracks={shown}>
    <FlashList
      data={shown}
      keyExtractor={(t) => t.key}
      contentContainerStyle={{ paddingBottom: space.xl + chromeInset }}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      ListEmptyComponent={tracks.length ? <EmptyState icon="search" title="No matches" message={`Nothing here matches “${filtering.trim()}”.`} /> : empty}
      ListHeaderComponent={
        tracks.length > 0 ? (
          <>
            {tracks.length >= FILTER_FROM ? (
              <FilterField value={query} onChange={setQuery} placeholder={`Find in ${tracks.length} songs`} />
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

/** "Find in …" box above a long list; filters as you type. */
function FilterField({ value, onChange, placeholder, flush }: { value: string; onChange: (v: string) => void; placeholder: string; flush?: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  const wide = useIsWide();
  const gutter = useGutter();
  return (
    <View style={[styles.filter, { marginHorizontal: flush ? space.xs + 2 : wide ? gutter : space.lg }]}>
      <Icon name="search" size={18} color={colors.textTertiary} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.textTertiary}
        style={styles.filterInput}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        accessibilityLabel={placeholder}
      />
      {value ? <IconButton icon="close" label="Clear" size={18} diameter={32} onPress={() => onChange('')} /> : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: space.md },
  // Frames drawn as borders, never as fills under the list: it covers the page, and each fill under it is paid per frame.
  window: { flex: 1, marginHorizontal: space.sm },
  windowEdge: { flex: 1, borderColor: '#10182C', borderLeftWidth: 1.5, borderRightWidth: 1.5 },
  windowMetal: { flex: 1, borderColor: colors.surface2, borderTopWidth: 5, borderLeftWidth: 5, borderRightWidth: 5 },
  lcd: { flex: 1, borderWidth: 1.5, borderBottomWidth: 0, borderColor: '#10182C', paddingTop: space.sm, backgroundColor: LCD_PALETTE.bg },
  chipsScroll: { flexGrow: 0 },
  chips: { gap: space.sm, paddingBottom: space.md },
  gridCell: { flex: 1, paddingHorizontal: space.xs + 2, paddingBottom: space.lg },
  gridNote: { paddingHorizontal: space.xs + 2, paddingBottom: space.md },
  gridNoteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    minHeight: 44,
    paddingHorizontal: space.xs + 2,
    marginBottom: space.xs,
  },
  filter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 44,
    paddingLeft: space.md,
    paddingRight: space.xs,
    marginBottom: space.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
  },
  gridTools: { paddingBottom: space.sm },
  gridToolsRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.xs + 2, paddingBottom: space.sm },
  filterInput: { flex: 1, color: colors.text, fontSize: 15, paddingVertical: space.sm },
  groupHeading: { paddingTop: space.lg },
  playRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingLeft: space.lg, paddingRight: space.md, paddingVertical: space.sm },
  newTile: {
    width: 56,
    height: 56,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.border,
    borderStyle: 'dashed',
  },
}));
