import { LibraryPins, PinAction, openAlbumLibraryActions } from '@/ui/components/LibraryPins';
import { SheetAction, SheetHeader } from '@/ui/components/ActionSheet';
import { showSheet } from '@/ui/overlay';
import { NoMusicYet, useNoMusic } from '@/ui/components/NoMusicYet';
import { songMenuHint } from '@/ui/song-hint';
import { LibraryTrackList } from '@/ui/components/LibraryTrackList';
import { FilterField, FILTER_FROM } from '@/ui/components/LibraryFilterField';
import { FlashList } from '@shopify/flash-list';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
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
  type ArtistView,
  type Unreachable,
  fileStorageSupported,
  unreachablePrefix,
  useConnection,
} from '@/core';
import { playlistRows } from '@/core/server-playlists-pure';
import { canImport, openLibraryImport } from '@/ui/components/LibraryImportActions';
import { BlurScope } from '@/ui/chrome';
import { Backdrop } from '@/ui/components/Backdrop';
import { AlbumCard } from '@/ui/components/AlbumCard';
import { Chip } from '@/ui/components/Chip';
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
import { SilverWindow } from '@/ui/components/SilverWindow';
import { Text } from '@/ui/components/Text';
import { artistCountLabel, artistUnit, plural } from '@/ui/format';
import { haptics } from '@/ui/haptics';
import { filterAlbums, sortAlbums, sortArtists, type AlbumSort, type ArtistSort } from '@/ui/list-sort';
import { nav } from '@/ui/nav';
import { LibrarySectionRail, useKeyboardOpen, useLibraryInset, useLibrarySection } from '@/ui/components/LibrarySectionRail';
import { sectionsFor } from '@/ui/library-sections';
import { useGutter, useIsWide, useScreenShape } from '@/ui/layout';
import { gridColumns } from '@/ui/layout-pure';
import { makeStyles, radius, silverEdge, space, useColors } from '@/ui/theme';
import { TV_FIRST } from '@/ui/tv/FocusScope';
import { DEVICE, forDevice, hasFilePicker, isTv } from '@/ui/tv/tv';

export default function LibraryScreen() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  // The route param is the single source of truth, so shortcuts (Home → Liked) always win over a stale chip.
  const { section: filter, select } = useLibrarySection();
  const wide = useIsWide();
  const gutter = useGutter();
  // A turned phone has no height for a rail at the bottom: the chips share the title's row.
  const { short } = useScreenShape();
  const compact = useCompactLibrary();
  // A turned phone with the keyboard up has room for little more than the filter box: the title row and the pins
  // make way, or what is typed sits under the keyboard.
  const keyboard = useKeyboardOpen();
  // The list the glass chip track blurs (see `BlurScope`); the rail is outside it.
  const listTarget = useRef<ComponentRef<typeof View>>(null);

  return (
    <View style={styles.flex}>
      <BlurScope target={listTarget} style={[styles.root, { paddingTop: insets.top + (wide ? space.xxl : short ? space.xs : space.md) }]}>
        <Backdrop />
        <View style={[styles.header, short && styles.headerShort, { paddingLeft: gutter, paddingRight: wide ? gutter : space.sm }, compact && keyboard && styles.away]}>
          <Text variant={short ? 'heading' : 'display'} style={!short && styles.flex}>
            Library
          </Text>
          {short ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.flex} contentContainerStyle={styles.chipsInline}>
              {sectionsFor(fileStorageSupported).map((f) => (
                <Chip key={f.key} nativeID={filter === f.key ? TV_FIRST : undefined} label={f.label} selected={filter === f.key} onPress={() => select(f.key)} />
              ))}
            </ScrollView>
          ) : null}
          <IconButton icon="shapes" label="Genres, years, folders" onPress={() => router.push("/browse")} />
          {fileStorageSupported && canImport ? <IconButton icon="folder-open-outline" label="Import music from device" onPress={openLibraryImport} /> : null}
        </View>
        {compact ? null : <LibraryPins />}
        {wide ? (
          // The wide layout has no thumb to reach for: the chips stay under the title.
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.chipsScroll}
            contentContainerStyle={[styles.chips, { paddingHorizontal: gutter }]}>
            {sectionsFor(fileStorageSupported).map((f) => (
              <Chip key={f.key} nativeID={filter === f.key ? TV_FIRST : undefined} label={f.label} selected={filter === f.key} onPress={() => select(f.key)} />
            ))}
          </ScrollView>
        ) : null}
        {/* Silver on a phone: an LCD in a metal window, like a player's playlist editor; the chips close it. */}
        <SilverWindow title={sectionsFor(fileStorageSupported).find((f) => f.key === filter)?.label ?? 'Library'} fill open untitled={compact && keyboard} bodyStyle={styles.windowBody}>
        {filter === 'playlists' ? <PlaylistsList /> : null}
        {filter === 'recents' ? <RecentsList /> : null}
        {filter === 'albums' ? <AlbumsGrid /> : null}
        {filter === 'artists' ? <ArtistsGrid /> : null}
        {filter === 'songs' ? <SongsList /> : null}
        {filter === 'liked' ? <LikedList /> : null}
        {filter === 'downloaded' ? <DownloadedList /> : null}
        {filter === 'device' ? <DeviceList /> : null}
        </SilverWindow>
      </BlurScope>
      {wide || short ? null : <LibrarySectionRail section={filter} onSelect={select} blurTarget={listTarget} />}
    </View>
  );
}

/**
 * A turned phone: only the title row stays put, so the list has the height. Not the TV, whose window is as short but
 * is driven by the remote.
 */
function useCompactLibrary(): boolean {
  return useScreenShape().short && !isTv;
}

/** The pins at the top of a list, where a turned phone scrolls them away with it. */
function ListPins({ outdent = 0 }: { outdent?: number }) {
  const compact = useCompactLibrary();
  const keyboard = useKeyboardOpen();
  if (!compact || keyboard) return null;
  return (
    <View style={{ marginHorizontal: -outdent }}>
      <LibraryPins />
    </View>
  );
}

const importPlaylistFile = () => router.push('/import-playlist-file');

/** The two ways to bring a playlist: they differ in where the songs come from, so the sheet says so. */
function openPlaylistImport() {
  showSheet(
    <>
      <SheetHeader title="Import playlist" />
      <SheetAction
        icon="link-outline"
        label="From a link"
        caption="Spotify, SoundCloud, YouTube · downloads songs"
        onPress={nav.importPlaylist}
      />
      <SheetAction
        icon="file-music"
        label="From a file"
        caption="M3U, PLS, XSPF · finds songs you already have"
        onPress={importPlaylistFile}
      />
    </>,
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
  const wide = useIsWide();
  const noMusic = useNoMusic();
  const items = useMemo(() => playlistRows(playlists, server), [playlists, server]);
  return (
    <FlashList
      data={items}
      keyExtractor={(item) => (item.type === 'heading' ? `h:${item.title}` : `${item.type}:${item.playlist.id}`)}
      getItemType={(item) => item.type}
      contentContainerStyle={{ paddingBottom: space.xl + chromeInset }}
      ListHeaderComponent={
        <>
          <ListPins />
          <ListRow
            leading={
              <View style={styles.newTile}>
                <Icon name="add" size={28} color={colors.accentText} />
              </View>
            }
            title="New playlist"
            onPress={promptNewPlaylist}
          />
          {hasFilePicker || admin ? (
            <ListRow
              leading={
                <View style={styles.newTile}>
                  <Icon name="playlist-import" size={26} color={colors.accentText} />
                </View>
              }
              title="Import playlist"
              subtitle={!admin ? 'From a playlist file' : hasFilePicker ? 'From a link or a file' : 'From a link'}
              onPress={admin && hasFilePicker ? openPlaylistImport : admin ? nav.importPlaylist : importPlaylistFile}
            />
          ) : null}
        </>
      }
      ListEmptyComponent={noMusic ? <NoMusicYet /> : <EmptyState icon="list" title="No playlists yet" message={songMenuHint(wide, 'Add to playlist')} />}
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

/** Columns for the album and artist grids, from the measured width of the page. */
function useColumns(): { columns: number; setPageW: (w: number) => void } {
  const wide = useIsWide();
  const shape = useScreenShape();
  const [pageW, setPageW] = useState(0);
  // Wide layout: as many ~190px columns as the page column fits.
  const columns = pageW <= 0 ? 2 : wide ? Math.max(3, Math.floor((pageW - 48) / 190)) : gridColumns(shape, pageW);
  return { columns, setPageW };
}

function AlbumsGrid() {
  const styles = useStyles();
  const chromeInset = useLibraryInset();
  const wide = useIsWide();
  const { columns, setPageW } = useColumns();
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
      key={wide ? columns : 'phone'}
      data={shown}
      numColumns={columns}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      keyExtractor={(a) => `${a.origin}:${a.id}`}
      contentContainerStyle={{ paddingHorizontal: wide ? space.xl : space.md, paddingBottom: space.xl + chromeInset }}
      ListHeaderComponent={
        <>
          <ListPins outdent={wide ? space.xl : space.md} />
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
          {fileStorageSupported && canImport ? <PrimaryButton label="Import music" icon="add" variant="surface" onPress={openLibraryImport} /> : null}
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
            onLongPress={(anchor) => openAlbumLibraryActions(item, anchor)}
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
  const { columns, setPageW } = useColumns();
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
        key={wide ? columns : 'phone'}
        data={shown}
        numColumns={columns}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        keyExtractor={(a) => `${a.origin}:${a.id}`}
        contentContainerStyle={{ paddingHorizontal: wide ? space.xl : space.md, paddingBottom: space.xl + chromeInset }}
        ListHeaderComponent={
          <>
            <ListPins outdent={wide ? space.xl : space.md} />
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
              subtitle={[artistCountLabel(item, unit), item.origin === 'local' && onServer.has(foldName(item.name)) ? `on this ${DEVICE}` : '']
                .filter(Boolean)
                .join(' · ')}
              artworkUri={item.artworkUri}
              round
              recyclingKey={`${item.origin}:${item.id}`}
              onPress={() => nav.artist(item.id, item.origin)}
              onLongPress={(anchor) => showSheet(
                <>
                  <SheetHeader title={item.name} />
                  <PinAction target={{ kind: 'artist', id: item.id, origin: item.origin, title: item.name }} />
                </>, { anchor },
              )}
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
  if (useCompactLibrary())
    return (
      <View style={styles.gridToolsRow}>
        {filter ? <FilterField {...filter} inline /> : null}
        <Text variant="caption" style={!filter && styles.flex}>
          {count}
        </Text>
        {sort}
      </View>
    );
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
        {unreachablePrefix(why, phoneOffline)} · {what} on this {DEVICE}
      </Text>
    );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Access token refused. Showing ${what} on this ${DEVICE}. Open Settings to fix the token.`}
      onPress={() => nav.settingsPage('server')}
      style={styles.gridNoteButton}>
      <Text variant="caption" style={styles.flex}>
        Access token refused · {what} on this {DEVICE}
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
            <PrimaryButton label="Open Settings" icon="settings-outline" variant="surface" onPress={() => nav.settingsPage('server')} />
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
      empty={<EmptyState icon="heart-outline" title="Nothing liked yet" message={forDevice('Tap the heart in the player to save songs here.')} />}
    />
  );
}

function DownloadedList() {
  const wide = useIsWide();
  const tracks = useLocalTracks().filter((t) => t.origin === 'remote' || (t.network && t.localUri));
  return (
    <TrackList
      list="downloaded"
      tracks={tracks}
      extra={<IconButton icon="settings-outline" label="Manage downloads" variant="filled" onPress={nav.downloads} />}
      empty={
        <EmptyState
          icon="arrow-down-circle-outline"
          title="No downloads"
          message={`Server songs you download play offline. ${songMenuHint(wide, 'Download')}`}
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
      extra={canImport ? <IconButton icon="add" label="Import music" variant="filled" onPress={openLibraryImport} /> : undefined}
      empty={
        <EmptyState
          icon="phone-portrait-outline"
          title="No music on this device"
          message={hasFilePicker ? forDevice('Import audio files from your phone. They stay on this phone.') : canImport ? 'Send music to this TV from a phone or computer on the same network.' : 'This TV has no files app to import audio from.'}>
          {canImport ? <PrimaryButton label="Import music" icon="add" onPress={openLibraryImport} /> : null}
        </EmptyState>
      }
    />
  );
}

function TrackList(props: Omit<Parameters<typeof LibraryTrackList>[0], 'bottomInset' | 'top' | 'compact'>) {
  return <LibraryTrackList {...props} bottomInset={useLibraryInset()} top={<ListPins />} compact={useCompactLibrary()} />;
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: space.md },
  windowBody: { paddingTop: space.sm },
  chipsScroll: { flexGrow: 0 },
  chips: { gap: space.sm, paddingBottom: space.md },
  headerShort: { gap: space.xs, marginBottom: space.xs },
  away: { display: 'none' },
  chipsInline: { gap: space.sm, alignItems: 'center', paddingHorizontal: space.sm },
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
  gridTools: { paddingBottom: space.sm },
  gridToolsRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.xs + 2, paddingBottom: space.sm },
  groupHeading: { paddingTop: space.lg },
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
    ...silverEdge(colors),
  },
}));
