import { FlashList } from '@shopify/flash-list';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useNavigation } from 'expo-router';
import { useCallback, useDeferredValue, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { ActivityIndicator, Keyboard, Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  clearSearchHistory,
  player,
  pushSearchAlbum,
  pushSearchArtist,
  pushSearchQuery,
  pushSearchTrack,
  removeSearchEntry,
  useSearch,
  useSearchHistory,
  type AlbumView,
  type AppTrack,
  type ArtistView,
  type SearchHistoryEntry,
  fileStorageSupported,
  unreachablePrefix,
  useConnection,
} from '@/core';
import { importMusic } from '@/ui/actions';
import { Backdrop } from '@/ui/components/Backdrop';
import { Artwork } from '@/ui/components/Artwork';
import { EmptyState } from '@/ui/components/EmptyState';
import { NoMusicYet, useNoMusic } from '@/ui/components/NoMusicYet';
import { Icon, type IconName } from '@/ui/components/Icon';
import { IconButton } from '@/ui/components/IconButton';
import { ListRow } from '@/ui/components/ListRow';
import { PressableScale } from '@/ui/components/PressableScale';
import { PrimaryButton } from '@/ui/components/PrimaryButton';
import { ServerUnreachable } from '@/ui/components/ServerUnreachable';
import { MetalCard, SilverWindow, useSilverWindows } from '@/ui/components/SilverWindow';
import { Text } from '@/ui/components/Text';
import { plural } from '@/ui/format';
import { SelectionScope } from '@/ui/components/SelectionScope';
import { onTrackMore } from '@/ui/components/TrackActions';
import { TrackRow } from '@/ui/components/TrackRow';
import { haptics } from '@/ui/haptics';
import { nav, type LibraryFilter } from '@/ui/nav';
import { useDesk } from '@/ui/desktop/store';
import { useChromeInset , useSurfaceFinish } from '@/ui/chrome';
import { useGutter, useIsWide, useScreenShape } from '@/ui/layout';
import { makeStyles, radius, silverEdge, space, useColors, withAlpha } from '@/ui/theme';
import { DEVICE, hasFilePicker, isTv } from '@/ui/tv/tv';

type Item =
  | { type: 'header'; key: string; title: string }
  | { type: 'track'; key: string; track: AppTrack; index: number }
  | { type: 'album'; key: string; album: AlbumView }
  | { type: 'artist'; key: string; artist: ArtistView };

const TRACK_LIMIT = 30;

export default function SearchScreen() {
  const styles = useStyles();
  const finish = useSurfaceFinish();
  const chromeInset = useChromeInset('tabs');
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const wide = useIsWide();
  const { short } = useScreenShape();
  const windows = useSilverWindows();
  const gutter = useGutter();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  // Wide layout: Ctrl+K, "/" and the sidebar's Search item focus the field.
  const focusTick = useDesk((s) => s.searchFocus);
  useEffect(() => {
    if (!focusTick) return;
    // After the tab switch has painted, so the field is visible and focusable.
    const t = setTimeout(() => {
      input.current?.focus();
      (input.current as unknown as HTMLInputElement | null)?.select?.();
    }, 30);
    return () => clearTimeout(t);
  }, [focusTick]);
  // Leaving the tab: drop focus. A focused field on an off-screen tab would take typed shortcuts, and when
  // a page closes over it the browser scrolls the tab pager sideways to bring the field into view. The
  // browser also hands focus back to it when a page above closes, so refuse focus while hidden too.
  const navigation = useNavigation();
  useFocusEffect(useCallback(() => () => input.current?.blur(), []));
  const deferred = useDeferredValue(query.trim());
  const history = useSearchHistory();
  const noMusic = useNoMusic();
  const { tracks, albums, artists, isLoading, unreachable, retry } = useSearch(deferred);
  const { phoneOffline } = useConnection();

  const shownTracks = tracks.slice(0, TRACK_LIMIT);
  const items: Item[] = [];
  if (deferred) {
    const anyLocal = shownTracks.length > 0 || artists.length > 0 || albums.length > 0;
    if (unreachable && anyLocal)
      items.push({
        type: 'header',
        key: 'h:offline',
        title: `${unreachablePrefix(unreachable, phoneOffline)} · results from this ${DEVICE}`,
      });
    if (shownTracks.length) {
      items.push({ type: 'header', key: 'h:tracks', title: 'Songs' });
      shownTracks.forEach((track, index) => items.push({ type: 'track', key: track.key, track, index }));
    }
    if (artists.length) {
      items.push({ type: 'header', key: 'h:artists', title: 'Artists' });
      artists.forEach((artist) => items.push({ type: 'artist', key: `ar:${artist.origin}:${artist.id}`, artist }));
    }
    if (albums.length) {
      items.push({ type: 'header', key: 'h:albums', title: 'Albums' });
      albums.forEach((album) => items.push({ type: 'album', key: `al:${album.origin}:${album.id}`, album }));
    }
  }

  const playAt = (index: number) => {
    haptics.tap();
    Keyboard.dismiss();
    const track = shownTracks[index];
    if (track) pushSearchTrack(track);
    player.playTracks(shownTracks, index);
  };

  const handleRecentPress = (entry: SearchHistoryEntry) => {
    if (entry.kind === 'query') {
      setQuery(entry.query);
    } else if (entry.kind === 'track') {
      haptics.tap();
      Keyboard.dismiss();
      pushSearchTrack(entry.track);
      player.playTracks([entry.track], 0);
    } else if (entry.kind === 'artist') {
      pushSearchArtist(entry.artist);
      nav.artist(entry.artist.id, entry.artist.origin);
    } else if (entry.kind === 'album') {
      pushSearchAlbum(entry.album);
      nav.album(entry.album.id, entry.album.origin);
    }
  };

  const field = (
      // Kept as a real parent on a TV, so the focus ring goes round the pill and not the input inside it.
      <View collapsable={!isTv} style={[styles.field, windows ? styles.fieldFramed : [finish, { marginHorizontal: gutter }], wide && styles.fieldWide, short && !windows && styles.fieldBeside]}>
        <Icon name="search" size={18} color={colors.textSecondary} />
        <TextInput
          disableFullscreenUI
          ref={input}
          value={query}
          onChangeText={setQuery}
          onFocus={() => {
            if (navigation.isFocused()) setIsFocused(true);
            else input.current?.blur();
          }}
          onBlur={() => setIsFocused(false)}
          onSubmitEditing={() => {
            const q = query.trim();
            if (q) pushSearchQuery(q);
          }}
          placeholder={wide ? 'Songs, artists, albums  ·  Ctrl K' : 'Songs, artists, albums'}
          placeholderTextColor={colors.textTertiary}
          selectionColor={colors.accent}
          cursorColor={colors.accent}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          clearButtonMode="never"
          style={styles.input}
        />
        {isLoading && deferred ? <ActivityIndicator size="small" color={colors.textSecondary} /> : null}
        {query ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={10} onPress={() => setQuery('')}>
            <Icon name="close-circle" size={18} color={colors.textSecondary} />
          </Pressable>
        ) : null}
      </View>
  );

  return (
    <View style={[styles.root, { paddingTop: insets.top + (wide ? space.xxl : short ? space.sm : space.md) }]}>
      <Backdrop />
      {/* One row on a turned phone; the same views upright, so turning keeps the field's focus and text. */}
      <View style={short && styles.headRow}>
        <Text variant="display" style={[styles.title, { paddingHorizontal: gutter }]}>
          Search
        </Text>
        <View style={short && styles.flex}>{windows ? <MetalCard style={styles.fieldFrame}>{field}</MetalCard> : field}</View>
      </View>

      {!deferred ? (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={{ paddingBottom: space.xxl + chromeInset }}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled">
          {history.length > 0 ? (
            <SilverWindow title="Recent searches" style={styles.window}>
            <View style={[styles.recentSection, windows && styles.recentInWindow]}>
              {windows ? null : (
                <View style={styles.recentHeader}>
                  <Text variant="subheading">Recent searches</Text>
                </View>
              )}
              {(isFocused ? history : history.slice(0, 5)).map((entry) => (
                <RecentHistoryRow
                  key={entry.id}
                  entry={entry}
                  onPress={() => handleRecentPress(entry)}
                  onRemove={() => removeSearchEntry(entry.id)}
                />
              ))}
              {isFocused ? (
                <View style={styles.clearBtnWrap}>
                  <PrimaryButton label="Clear recent searches" variant="surface" onPress={clearSearchHistory} />
                </View>
              ) : null}
            </View>
            </SilverWindow>
          ) : null}
          {noMusic ? <NoMusicYet /> : !isFocused || history.length === 0 ? <BrowseGrid /> : null}
        </ScrollView>
      ) : items.length === 0 && !isLoading && unreachable ? (
        // Not "no results": the server's music couldn't be searched at all.
        <ServerUnreachable reason={unreachable} message={`Nothing on this ${DEVICE} matches. Server results show up once it’s back.`} retry={retry} />
      ) : items.length === 0 && !isLoading ? (
        <EmptyState icon="search" title={`No results for “${deferred}”`} message="Try a different spelling, or search by artist or album." />
      ) : (
        <SilverWindow title="Results" fill style={styles.results}>
        <SelectionScope tracks={shownTracks}>
        <FlashList
          data={items}
          keyExtractor={(item) => item.key}
          getItemType={(item) => item.type}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: space.xl + chromeInset }}
          renderItem={({ item }) => {
            switch (item.type) {
              case 'header':
                return (
                  <Text variant="subheading" style={[styles.section, { paddingHorizontal: gutter }]}>
                    {item.title}
                  </Text>
                );
              case 'track':
                return <TrackRow track={item.track} index={item.index} onPress={playAt} onMore={onTrackMore} subtitle="artist-album" />;
              case 'artist':
                return (
                  <ListRow
                    leading={<Artwork uri={item.artist.artworkUri} label={item.artist.name} size={48} round recyclingKey={item.key} />}
                    title={item.artist.name}
                    subtitle={`Artist · ${item.artist.trackCount || !item.artist.albumCount ? plural(item.artist.trackCount, 'song') : plural(item.artist.albumCount, 'album')}`}
                    chevron
                    onPress={() => {
                      pushSearchArtist(item.artist);
                      nav.artist(item.artist.id, item.artist.origin);
                    }}
                  />
                );
              case 'album':
                return (
                  <ListRow
                    leading={<Artwork uri={item.album.artworkUri} label={item.album.title} size={48} recyclingKey={item.key} />}
                    title={item.album.title}
                    subtitle={`Album · ${item.album.artist}${item.album.year ? ` · ${item.album.year}` : ''}`}
                    chevron
                    onPress={() => {
                      pushSearchAlbum(item.album);
                      nav.album(item.album.id, item.album.origin);
                    }}
                  />
                );
            }
          }}
        />
        </SelectionScope>
        </SilverWindow>
      )}
    </View>
  );
}

function RecentHistoryRow({
  entry,
  onPress,
  onRemove,
}: {
  entry: SearchHistoryEntry;
  onPress: () => void;
  onRemove: () => void;
}) {
  const styles = useStyles();
  const colors = useColors();
  let leading: ReactNode;
  let title: string;
  let subtitle: string | undefined;

  switch (entry.kind) {
    case 'track':
      leading = <Artwork uri={entry.track.artworkUri} label={entry.track.title} size={48} recyclingKey={entry.id} />;
      title = entry.track.title;
      subtitle = `Song · ${entry.track.artist}`;
      break;
    case 'artist':
      leading = <Artwork uri={entry.artist.artworkUri} label={entry.artist.name} size={48} round recyclingKey={entry.id} />;
      title = entry.artist.name;
      subtitle = 'Artist';
      break;
    case 'album':
      leading = <Artwork uri={entry.album.artworkUri} label={entry.album.title} size={48} recyclingKey={entry.id} />;
      title = entry.album.title;
      subtitle = `Album · ${entry.album.artist}`;
      break;
    case 'query':
      leading = (
        <View style={styles.queryIconContainer}>
          <Icon name="search" size={20} color={colors.textSecondary} />
        </View>
      );
      title = entry.query;
      subtitle = undefined;
      break;
  }

  return (
    <ListRow
      leading={leading}
      title={title}
      subtitle={subtitle}
      onPress={onPress}
      nestedActions
      trailing={
        <IconButton
          icon="close"
          label="Remove"
          size={18}
          diameter={32}
          color={colors.textTertiary}
          onPress={onRemove}
        />
      }
    />
  );
}

/** `hue`: the tile's own colour. Tiles are tinted with it over the theme's card colour, so they follow the theme. */
type BrowseItem = { label: string; icon: IconName; hue: string; filter?: LibraryFilter; action?: () => void };
const BROWSE_ALL: BrowseItem[] = [
  { label: 'Liked songs', icon: 'heart', hue: '#E5484D', filter: 'liked' },
  { label: 'Downloaded', icon: 'arrow-down-circle', hue: '#3B82F6', filter: 'downloaded' },
  { label: 'On this device', icon: 'phone-portrait', hue: '#1FA67A', filter: 'device' },
  { label: 'Playlists', icon: 'list', hue: '#9B5DE5', filter: 'playlists' },
  { label: 'Albums', icon: 'disc', hue: '#E07B39', filter: 'albums' },
  { label: 'Import music', icon: 'add-circle', hue: '#5B6CF0', action: importMusic },
];
const FILE_ONLY = new Set(['Downloaded', 'On this device', 'Import music']);
const BROWSE = (fileStorageSupported ? BROWSE_ALL : BROWSE_ALL.filter((b) => !FILE_ONLY.has(b.label))).filter(
  (b) => hasFilePicker || b.action !== importMusic,
);

function BrowseGrid() {
  const styles = useStyles();
  const colors = useColors();
  // A wash of the tile's hue over the card colour: strong enough to tell the tiles apart, light enough that the
  // theme's own text colour reads on it in light and dark themes alike.
  const [from, to] = colors.isLight ? [0.26, 0.08] : [0.42, 0.1];
  const wide = useIsWide();
  const gutter = useGutter();
  const windows = useSilverWindows();
  const { row } = useScreenShape();
  return (
    <SilverWindow title="Shortcuts" body="plate" style={styles.window}>
    <View style={[styles.browse, windows ? styles.browseInWindow : { paddingHorizontal: gutter }]}>
      {windows ? null : (
        <Text variant="subheading" style={styles.browseTitle}>
          Shortcuts
        </Text>
      )}
      <View style={styles.grid}>
        {BROWSE.map((b) => (
          <PressableScale
            key={b.label}
            accessibilityRole="button"
            accessibilityLabel={b.label}
            style={[styles.tile, wide && styles.tileWide, row && !wide && styles.tileRow]}
            onPress={() => (b.action ? b.action() : nav.library(b.filter))}>
            <LinearGradient
              colors={[withAlpha(b.hue, from), withAlpha(b.hue, to)]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.tileFill}>
              {/* Capped at 1.5x: at the largest system sizes a one-word label ("Downloaded") otherwise breaks
                  mid-word across two lines of a half-width tile. */}
              <Text variant="subheading" numberOfLines={2} maxFontSizeMultiplier={TILE_FONT_MAX}>
                {b.label}
              </Text>
              <View style={styles.tileIcon}>
                <Icon name={b.icon} size={40} color={withAlpha(b.hue, 0.9)} />
              </View>
            </LinearGradient>
          </PressableScale>
        ))}
      </View>
    </View>
    </SilverWindow>
  );
}

/** Largest font scale the browse tile labels follow (see the tile). */
const TILE_FONT_MAX = 1.5;

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  title: { marginBottom: space.md },
  headRow: { flexDirection: 'row', alignItems: 'center' },
  fieldBeside: { marginLeft: 0 },
  tileRow: { width: '30%' },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    height: 48,
    marginBottom: space.md,
    paddingHorizontal: space.md + 2,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
  },
  // Silver: the frame around it is the field's edge and fill.
  fieldFrame: { marginHorizontal: space.sm, marginBottom: space.md },
  fieldFramed: { marginBottom: 0, borderRadius: 0, backgroundColor: 'transparent' },
  window: { marginBottom: space.lg },
  results: { marginBottom: space.sm },
  fieldWide: { maxWidth: 560, marginBottom: space.lg },
  // The browser's focus ring is web-only; Android can't parse `outlineStyle: none` and logs an error for every render.
  input: { flex: 1, height: '100%', color: colors.text, fontSize: 16, fontWeight: '500', ...(Platform.OS === 'web' ? { outlineStyle: 'none' } : null) } as object,
  section: { paddingTop: space.lg, paddingBottom: space.sm },
  recentSection: { paddingBottom: space.md },
  recentInWindow: { paddingBottom: 0 },
  recentHeader: { paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.xs },
  queryIconContainer: {
    width: 48,
    height: 48,
    borderRadius: radius.sm,
    backgroundColor: colors.surface2,
    ...silverEdge(colors),
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearBtnWrap: {
    paddingHorizontal: space.lg,
    paddingTop: space.md,
  },
  browse: { paddingTop: space.md },
  browseInWindow: { padding: space.md },
  browseTitle: { marginBottom: space.md },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  tile: { width: '47.5%', flexGrow: 1, minHeight: 96, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.surface2, ...silverEdge(colors) },
  tileWide: { width: '23%', flexGrow: 0, minHeight: 120 },
  tileFill: { flex: 1, padding: space.md, paddingBottom: space.xl + space.md },
  tileIcon: { position: 'absolute', right: -4, bottom: -6, transform: [{ rotate: '-14deg' }] },
}));
