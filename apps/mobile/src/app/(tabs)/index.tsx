import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { RefreshControl, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  player,
  recheckServer,
  useLikedTracks,
  useLocalAlbums,
  useDownloads,
  useLocalTracks,
  useMixes,
  useRecentlyPlayed,
  useRemoteAlbums,
  useRemoteTracks,
  useConnection,
  useServerKind,
  connectionLabel,
  type Connection,
  type AlbumView,
  type AppTrack,
  fileStorageSupported,
  saveConnection,
  blednifyReachable,
  DEMO_SERVER_URL,
} from '@/core';
import { perfMark } from '@/core/perf-mark';
import { importMusic } from '@/ui/actions';
import { Backdrop } from '@/ui/components/Backdrop';
import { AlbumCard } from '@/ui/components/AlbumCard';
import { Artwork } from '@/ui/components/Artwork';
import { EmptyState } from '@/ui/components/EmptyState';
import { Icon } from '@/ui/components/Icon';
import { IconButton } from '@/ui/components/IconButton';
import { PlaylistArtwork } from '@/ui/components/PlaylistArtwork';
import { PressableScale } from '@/ui/components/PressableScale';
import { PrimaryButton } from '@/ui/components/PrimaryButton';
import { Rail, useRailCardWidth } from '@/ui/components/Rail';
import { WrappedBanner } from '@/ui/components/stats/WrappedBanner';
import { SilverWindow, useSilverWindows } from '@/ui/components/SilverWindow';
import { StatusBarScrim } from '@/ui/components/StatusBarScrim';
import { Text } from '@/ui/components/Text';
import { openTrackActions } from '@/ui/components/TrackActions';
import { contextMenu } from '@/ui/desktop/web';
import { haptics } from '@/ui/haptics';
import { nav } from '@/ui/nav';
import type { SheetAnchor } from '@/ui/overlay';
import { useChromeInset , useSurfaceFinish } from '@/ui/chrome';
import { useGutter, useIsWide, useScreenShape } from '@/ui/layout';
import { cardEdge, makeStyles, radius, space, useColors } from '@/ui/theme';
import { TV_FIRST } from '@/ui/tv/FocusScope';
import { DEVICE, hasFilePicker, isTv } from '@/ui/tv/tv';
import { TvPairPanel } from '@/ui/tv/TvPairPanel';
import { spokenLabel } from '@/ui/a11y';
import { plural } from '@/ui/format';

function greeting(date = new Date()) {
  const h = date.getHours();
  if (h < 5) return 'Good night';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

const albumKey = (a: AlbumView) => `${a.origin}:${a.id}`;
const trackKey = (t: AppTrack) => t.key;

/** Distinct albums of recently played tracks, most recent first; the track supplies art and ids. */
function recentAlbumsOf(tracks: readonly AppTrack[]): { key: string; track: AppTrack }[] {
  const seen = new Set<string>();
  const out: { key: string; track: AppTrack }[] = [];
  for (const t of tracks) {
    if (!t.album || !t.albumId) continue;
    const key = `${t.origin}:${t.albumId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ key, track: t });
  }
  return out;
}

export default function HomeScreen() {
  const styles = useStyles();
  const finish = useSurfaceFinish();
  const chromeInset = useChromeInset('tabs');
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      scrollY.set(e.contentOffset.y);
    },
  });
  const wide = useIsWide();
  const gutter = useGutter();
  const { short } = useScreenShape();
  const cardW = useRailCardWidth();
  const conn = useConnection();
  const recent = useRecentlyPlayed(20);
  // The grid already lists recent tracks; the rail shows the albums they came from.
  const recentAlbums = useMemo(() => recentAlbumsOf(recent), [recent]);
  const liked = useLikedTracks();
  const mixes = useMixes();
  const localTracks = useLocalTracks();
  const localAlbums = useLocalAlbums();
  const newOnServer = useRemoteTracks({ sort: 'added' });
  const remoteAlbums = useRemoteAlbums();
  const [refreshing, setRefreshing] = useState(false);
  const [demo, setDemo] = useState<'idle' | 'checking' | 'down'>('idle');

  // The demo runs on the author's own server: check it answers before making it the stranger's server, so a
  // dead demo leaves the welcome screen (and its other ways in) instead of a "Server offline" they never chose.
  const tryDemo = useCallback(async () => {
    setDemo('checking');
    if (await blednifyReachable(DEMO_SERVER_URL)) saveConnection(DEMO_SERVER_URL, '');
    else setDemo('down');
  }, []);

  const fresh = newOnServer.tracks.slice(0, 20);
  const albums = remoteAlbums.albums.slice(0, 20);
  const downloading = useDownloads().active.length > 0;
  const hasServer = conn.serverUrl.length > 0;
  const login = useServerKind() !== 'blednify';
  const hasLibrary = localTracks.length > 0 || recent.length > 0 || liked.length > 0;
  const showWelcome = !hasServer && !hasLibrary;
  // For tools/perf/measure.sh: Home has something real on screen (see core/perf-mark.ts).
  const hasContent = showWelcome || hasLibrary || fresh.length > 0;
  useEffect(() => {
    if (hasContent) perfMark('home-content');
  }, [hasContent]);
  // No connection at all: always say so (cached "New on server" cards don't make the phone online). A server that
  // doesn't answer while the phone is online only gets the card when there's nothing cached to show instead.
  const notice = conn.state === 'phone-offline' || ((conn.state === 'server-offline' || conn.state === 'needs-token') && fresh.length === 0) ? conn.state : null;

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    newOnServer.refetch();
    remoteAlbums.refetch();
    // Pulling also asks whether the server is there (the "Server offline" card otherwise waits for its next poll).
    recheckServer();
    // Queries are stale-while-revalidate; the spinner is only a gesture acknowledgement.
    setTimeout(() => setRefreshing(false), 700);
  }, [newOnServer, remoteAlbums]);

  return (
    <View style={styles.root}>
      <Backdrop />
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        style={styles.fill}
        contentContainerStyle={{ paddingTop: insets.top + (wide ? space.xxl : short ? space.sm : space.md), paddingBottom: space.xxl + chromeInset }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          hasServer ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.accent}
              colors={[colors.accent]}
              progressBackgroundColor={colors.surface2}
            />
          ) : undefined
        }>
        <View style={[styles.header, short && styles.headerShort, { paddingLeft: gutter, paddingRight: wide ? gutter : space.sm }]}>
          <View style={styles.headerText}>
            <Text variant="display" numberOfLines={1} adjustsFontSizeToFit>
              {greeting()}
            </Text>
            <ServerPill state={conn.state} trackCount={conn.trackCount} />
          </View>
          {fileStorageSupported && downloading ? <IconButton icon="arrow-down-circle-outline" label="Downloads" onPress={nav.downloads} /> : null}
          {/* The wide layout's sidebar has Settings. */}
          {/* The TV's rail has them too. */}
          {wide || isTv ? null : <IconButton icon="settings-outline" label="Settings" variant={colors.silver ? 'filled' : 'plain'} onPress={nav.settings} />}
        </View>

        {showWelcome && isTv ? (
          // Typing an address with a remote is slow: the phone does it, the demo is one press away.
          <View style={[styles.tvWelcome, { paddingHorizontal: gutter }]}>
            <Text variant="subheading">Your music, nothing else</Text>
            <TvPairPanel />
            <View style={styles.tvWays}>
              <PrimaryButton nativeID={TV_FIRST} label="Try the demo" icon="play" loading={demo === 'checking'} onPress={tryDemo} />
              <PrimaryButton label="Type it with the remote" icon="server-outline" variant="surface" onPress={() => nav.settingsPage('server')} />
              {hasFilePicker ? <PrimaryButton label="Import music" icon="add" variant="surface" onPress={importMusic} /> : null}
            </View>
            {demo === 'down' ? (
              <Text variant="caption" accessibilityLiveRegion="polite">
                {"The demo server isn't answering right now. Try again later, or connect your own server."}
              </Text>
            ) : null}
          </View>
        ) : showWelcome ? (
          <EmptyState
            stacked
            icon="musical-notes"
            title="Your music, nothing else"
            message={
              fileStorageSupported
                ? 'Connect your Blednify, Navidrome or Jellyfin server to stream your collection, import audio files already on this phone, or try the demo.'
                : 'Connect your Blednify, Navidrome or Jellyfin server to stream your collection, or try the demo.'
            }>
            <PrimaryButton label="Try the demo" icon="play" loading={demo === 'checking'} onPress={tryDemo} />
            {demo === 'down' ? (
              <Text variant="caption" style={styles.demoDown} accessibilityLiveRegion="polite">
                {"The demo server isn't answering right now. Try again later, or connect your own server."}
              </Text>
            ) : null}
            <PrimaryButton label="Connect Blednify server" icon="server-outline" variant="surface" onPress={() => nav.settingsPage('server')} />
            <PrimaryButton label="Use Navidrome" icon="key-outline" variant="surface" onPress={() => nav.settingsSubsonic()} />
            <PrimaryButton label="Use Jellyfin" icon="key-outline" variant="surface" onPress={() => nav.settingsJellyfin()} />
            {fileStorageSupported ? <PrimaryButton label="Import music" icon="add" variant="surface" onPress={importMusic} /> : null}
          </EmptyState>
        ) : (
          <>
            <QuickGrid recent={recent} likedCount={liked.length} />
            <WrappedBanner />

            {notice ? (
              <View style={[styles.notice, finish, { marginHorizontal: gutter }]}>
                <Icon name={notice === 'needs-token' ? 'key-outline' : 'cloud-offline-outline'} size={22} color={colors.textSecondary} />
                <View style={styles.noticeText}>
                  <Text variant="bodyStrong">{notice === 'needs-token' && login ? 'Your sign-in was refused' : NOTICE_TITLE[notice]}</Text>
                  <Text variant="caption">{noticeCaption(notice, login)}</Text>
                </View>
                {/* Settings can't bring the phone's network back. */}
                {notice === 'phone-offline' ? null : <IconButton icon="chevron-forward" label="Open settings" onPress={() => nav.settingsPage('server')} />}
              </View>
            ) : null}

            {mixes.length > 0 ? (
              <Rail
                title="Made for you"
                data={mixes}
                keyExtractor={(m) => m.id}
                renderItem={({ item }) => (
                  <AlbumCard
                    width={cardW}
                    title={item.title}
                    subtitle={plural(item.tracks.length, 'song')}
                    artworkUri={null}
                    renderArtwork={(size) => (
                      <PlaylistArtwork
                        uris={item.tracks.map((t) => t.artworkUri).filter((u): u is string => !!u)}
                        name={item.title}
                        size={size}
                        radius={radius.md}
                      />
                    )}
                    onPress={() => nav.mix(item.id)}
                  />
                )}
              />
            ) : null}

            {recentAlbums.length > 0 ? (
              <Rail
                title="Jump back in"
                data={recentAlbums}
                keyExtractor={(a) => a.key}
                renderItem={({ item }) => (
                  <AlbumCard
                    width={cardW}
                    title={item.track.album}
                    subtitle={item.track.artist}
                    artworkUri={item.track.artworkUri}
                    recyclingKey={item.key}
                    onPress={() => nav.album(item.track.albumId, item.track.origin)}
                  />
                )}
                actionLabel="See all"
                onAction={() => nav.library('recents')}
              />
            ) : null}

            <Rail
              title="New on server"
              data={fresh}
              keyExtractor={trackKey}
              renderItem={({ item, index }) => (
                <AlbumCard
                  width={cardW}
                  song
                  title={item.title}
                  subtitle={item.artist}
                  artworkUri={item.artworkUri}
                  recyclingKey={item.key}
                  onPress={() => {
                    haptics.tap();
                    player.playTracks(fresh, index);
                  }}
                  onLongPress={(anchor) => openTrackActions(item, { anchor })}
                />
              )}
            />
            <Rail
              title="Albums"
              data={albums}
              keyExtractor={albumKey}
              renderItem={({ item }) => (
                <AlbumCard
                  width={cardW}
                  title={item.title}
                  subtitle={item.artist}
                  artworkUri={item.artworkUri}
                  recyclingKey={albumKey(item)}
                  onPress={() => nav.album(item.id, item.origin)}
                />
              )}
              actionLabel="See all"
              onAction={() => nav.library('albums')}
            />
            <Rail
              title={`On this ${DEVICE}`}
              data={localAlbums}
              keyExtractor={albumKey}
              renderItem={({ item }) => (
                <AlbumCard
                  width={cardW}
                  title={item.title}
                  subtitle={item.artist}
                  artworkUri={item.artworkUri}
                  recyclingKey={albumKey(item)}
                  onPress={() => nav.album(item.id, item.origin)}
                />
              )}
              actionLabel={fileStorageSupported && hasFilePicker ? 'Import' : undefined}
              onAction={fileStorageSupported && hasFilePicker ? importMusic : undefined}
            />
          </>
        )}
      </Animated.ScrollView>
      <StatusBarScrim scrollY={scrollY} />
    </View>
  );
}

function ServerPill({ state, trackCount }: { state: Connection; trackCount: number }) {
  const styles = useStyles();
  const colors = useColors();
  const login = useServerKind() !== 'blednify';
  const label = connectionLabel(state, trackCount, { downloads: fileStorageSupported, login });
  if (state === 'none') return <Text variant="caption">{label}</Text>;
  const dot = state === 'online' ? colors.success : state === 'connecting' || state === 'phone-offline' ? colors.textTertiary : colors.danger;
  return (
    <View style={styles.pill}>
      <View style={[styles.pillDot, { backgroundColor: dot }]} />
      <Text variant="caption">{label}</Text>
    </View>
  );
}

/** Two-column quick-access tiles: Liked songs + recently played (up to 4 rows = 8 tiles). */
function QuickGrid({ recent, likedCount }: { recent: AppTrack[]; likedCount: number }) {
  const styles = useStyles();
  const wide = useIsWide();
  const gutter = useGutter();
  // Turned phones and tablets fit more tiles across.
  const { tablet, row } = useScreenShape();
  const tileShape = wide || !row ? null : tablet ? styles.tileQuarter : styles.tileThird;
  const hasLiked = likedCount > 0;
  const windows = useSilverWindows();
  const gridRecents = recent.slice(0, hasLiked ? 7 : 8);
  if (gridRecents.length === 0 && !hasLiked) return null;
  return (
    <SilverWindow title="Quick play" style={styles.gridWindow}>
    <View style={[styles.grid, windows ? styles.gridInWindow : { paddingHorizontal: gutter }, wide && styles.gridWide]}>
      {hasLiked ? (
        <QuickTile
          title="Liked songs"
          subtitle={plural(likedCount, 'song')}
          wide={wide}
          shape={tileShape}
          art={<Artwork uri={null} label="Liked" size={wide ? 64 : 56} radius={0} fallbackIcon="heart" />}
          onPress={() => nav.library('liked')}
        />
      ) : null}
      {gridRecents.map((t, i) => (
        <QuickTile
          key={t.key}
          title={t.title}
          subtitle={t.artist}
          wide={wide}
          shape={tileShape}
          art={<Artwork uri={t.artworkUri} label={t.album || t.title} size={wide ? 64 : 56} radius={0} recyclingKey={t.key} />}
          onPress={() => {
            haptics.tap();
            player.playTracks(recent, i);
          }}
          onLongPress={(anchor) => openTrackActions(t, { anchor })}
        />
      ))}
    </View>
    </SilverWindow>
  );
}

function QuickTile({
  title,
  subtitle,
  art,
  wide,
  shape,
  onPress,
  onLongPress,
}: {
  wide: boolean;
  shape: StyleProp<ViewStyle>;
  title: string;
  subtitle: string;
  art: ReactNode;
  onPress: () => void;
  onLongPress?: (anchor?: SheetAnchor) => void;
}) {
  const styles = useStyles();
  const finish = useSurfaceFinish();
  const [hovered, setHovered] = useState(false);
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={spokenLabel(title)}
      onPress={onPress}
      onLongPress={onLongPress ? () => onLongPress() : undefined}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      {...contextMenu(onLongPress)}
      style={[styles.tile, finish, wide && styles.tileWide, shape, hovered && styles.tileHover]}>
      {art}
      <View style={styles.tileText}>
        <Text variant="bodyStrong" numberOfLines={1} style={styles.tileTitle}>
          {title}
        </Text>
        <Text variant="caption" numberOfLines={1} style={styles.tileSub}>
          {subtitle}
        </Text>
      </View>
    </PressableScale>
  );
}

type Notice = 'phone-offline' | 'server-offline' | 'needs-token';

const NOTICE_TITLE: Record<Notice, string> = {
  'phone-offline': 'You’re offline',
  'server-offline': 'Server unreachable',
  'needs-token': 'Your server needs an access token',
};

/** Caption of the Home notice when the server's music can't be reached. */
function noticeCaption(n: Notice, login: boolean): string {
  if (n === 'phone-offline')
    return fileStorageSupported
      ? 'Your downloads and on-phone music still play. Server songs come back when you’re online.'
      : 'Your playlists and likes are here. Songs play again when you’re back online.';
  if (n === 'needs-token') return login ? 'Check the username and password in Settings.' : 'Add the access token in Settings.';
  return fileStorageSupported ? 'Playing from your phone. Check the address in Settings.' : 'Check the server address in Settings.';
}

const useStyles = makeStyles((colors) => ({
  tvWelcome: { alignItems: 'flex-start', gap: space.lg, paddingTop: space.lg },
  tvWays: { flexDirection: 'row', gap: space.md },
  root: { flex: 1, backgroundColor: colors.bg },
  fill: { flex: 1 },
  demoDown: { textAlign: 'center', color: colors.warning },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: space.xl },
  headerShort: { marginBottom: space.md },
  headerText: { flex: 1, gap: space.xs },
  pill: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  pillDot: { width: 7, height: 7, borderRadius: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.xxl },
  tile: {
    width: '48.6%',
    flexGrow: 1,
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.sm,
    backgroundColor: colors.surface2,
    overflow: 'hidden',
  },
  gridWide: { gap: space.md },
  gridWindow: { marginBottom: space.lg },
  gridInWindow: { padding: space.sm, marginBottom: 0 },
  tileWide: { width: '23.5%', flexGrow: 0, height: 64 },
  tileThird: { width: '32%' },
  tileQuarter: { width: '23.8%' },
  tileHover: { backgroundColor: colors.surface3 },
  tileText: { flex: 1, minWidth: 0, paddingHorizontal: space.sm + 2 },
  tileTitle: { fontSize: 13, lineHeight: 17 },
  tileSub: { fontSize: 11, lineHeight: 14 },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    marginBottom: space.xxl,
    padding: space.md,
    paddingLeft: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    ...cardEdge(colors),
  },
  noticeText: { flex: 1, gap: 2 },
}));
