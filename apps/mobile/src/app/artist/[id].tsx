import { useMemo } from 'react';
import { newestRelease } from '@/core/library-browse-pure';
import { ListRow } from '@/ui/components/ListRow';
import { FlashList } from '@shopify/flash-list';
import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { player, useArtist, useSettings, type AlbumView, type AppTrack } from '@/core';
import { Backdrop } from '@/ui/components/Backdrop';
import { AlbumCard } from '@/ui/components/AlbumCard';
import { PinAction } from '@/ui/components/LibraryPins';
import { SheetAction, SheetHeader } from '@/ui/components/ActionSheet';
import { showSheet } from '@/ui/overlay';
import { openArtistAdmin } from '@/ui/components/ArtistAdmin';
import { Artwork } from '@/ui/components/Artwork';
import { DetailColumns, useDetailPane } from '@/ui/components/DetailColumns';
import { DETAIL_GLOW_HEIGHT, DetailGlow, DetailGlowSurface, DetailHeader } from '@/ui/components/DetailHeader';
import { EmptyState } from '@/ui/components/EmptyState';
import { IconButton } from '@/ui/components/IconButton';
import { Loading } from '@/ui/components/Loading';
import { ChromeHost, useChromeInset } from '@/ui/chrome';
import { DockedMiniPlayer } from '@/ui/components/MiniPlayer';
import { OpenInApp } from '@/ui/components/OpenInApp';
import { openShare } from '@/ui/components/ShareSheet';
import { PrimaryButton } from '@/ui/components/PrimaryButton';
import { ServerUnreachable } from '@/ui/components/ServerUnreachable';
import { Rail, useRailCardWidth } from '@/ui/components/Rail';
import { FloatingBack } from '@/ui/components/ScreenHeader';
import { SilverPageWindow } from '@/ui/components/SilverWindow';
import { StatusBarScrim, useScrimScroll } from '@/ui/components/StatusBarScrim';
import { SectionHeader } from '@/ui/components/SectionHeader';
import { openTrackActions } from '@/ui/components/TrackActions';
import { SelectionScope } from '@/ui/components/SelectionScope';
import { TrackRow } from '@/ui/components/TrackRow';
import { plural } from '@/ui/format';
import { haptics } from '@/ui/haptics';
import { goBack, nav, parseOrigin } from '@/ui/nav';
import type { SheetAnchor } from '@/ui/overlay';
import { makeStyles, space } from '@/ui/theme';
import { isTv } from '@/ui/tv/tv';

const onMore = (track: AppTrack, _i: number, anchor?: SheetAnchor, select?: () => void) => openTrackActions(track, { hideArtist: true, anchor, select });
const albumKey = (a: AlbumView) => `${a.origin}:${a.id}`;

export default function ArtistScreen() {
  const styles = useStyles();
  const params = useLocalSearchParams<{ id: string; origin?: string }>();
  const origin = parseOrigin(params.origin);
  const insets = useSafeAreaInsets();
  const pane = useDetailPane();
  const { scrollY, offsetY, renderScrollComponent } = useScrimScroll(pane ? 0 : DETAIL_GLOW_HEIGHT);
  const chromeInset = useChromeInset('detail');
  const cardW = useRailCardWidth();
  const { artist, albums, tracks, isLoading, unreachable, retry } = useArtist(params.id, origin);
  const newest = useMemo(() => newestRelease(albums), [albums]);
  const { adminMode, adminToken } = useSettings();
  const admin = adminMode && !!adminToken;

  if (!artist) {
    return (
      <View style={styles.root}>
        <Backdrop />
        {isLoading ? (
          <Loading />
        ) : unreachable ? (
          <View style={[styles.root, styles.center]}>
            <ServerUnreachable reason={unreachable} message="This artist opens once the server is back. Downloaded songs play offline." retry={retry} />
          </View>
        ) : (
          <View style={[styles.root, styles.center]}>
            <EmptyState icon="person-outline" title="Artist not found" message="It may have been removed from the server or this device.">
              <PrimaryButton label="Go back" variant="surface" onPress={goBack} />
            </EmptyState>
          </View>
        )}
        <FloatingBack />
      </View>
    );
  }

  const play = (index: number) => {
    haptics.tap();
    player.playTracks(tracks, index);
  };
  const backdrop = artist.artworkUri ?? albums.find((a) => a.artworkUri)?.artworkUri ?? null;

  const header = (
    <DetailHeader
      renderArtwork={(size) => <Artwork uri={backdrop} label={artist.name} size={size} round priority="high" />}
      round
      backdropUri={backdrop}
      eyebrow="Artist"
      title={artist.name}
      meta={[plural(artist.albumCount || albums.length, 'album'), plural(artist.trackCount || tracks.length, 'song')].join(' · ')}
      onPlay={tracks.length ? () => player.playTracks(tracks, 0) : undefined}
      onShuffle={tracks.length ? () => player.playTracks(tracks, undefined, { shuffle: true }) : undefined}
      pane={pane}
      actions={
        <>
          <IconButton icon="ellipsis-horizontal" label="Artist options" variant="filled" onPress={() => showSheet(
            <>
              <SheetHeader title={artist.name} />
              <PinAction target={{ kind: 'artist', id: artist.id, origin: artist.origin, title: artist.name }} />
              {tracks.length ? <SheetAction icon="radio-outline" label="Start radio" onPress={() => player.playTracks(tracks, 0, { radio: true })} /> : null}
              {admin && artist.origin === 'remote' ? (
                <SheetAction icon="shield-checkmark-outline" label="Manage artist" keepOpen onPress={() => openArtistAdmin(artist)} />
              ) : null}
            </>
          )} />
          {artist.origin === 'remote' && !isTv ? (
            <IconButton
              icon="share-outline"
              label="Share artist"
              variant="filled"
              onPress={() =>
                openShare({ target: { kind: 'artist', id: artist.id }, title: artist.name, subtitle: 'Artist', artworkUri: backdrop })
              }
            />
          ) : null}
        </>
      }
    />
  );

  return (
    <ChromeHost overlay={<DockedMiniPlayer />}>
      <Backdrop />
      <SilverPageWindow title="Artist">
      <DetailColumns pane={pane} header={header} backdrop={<DetailGlow uri={backdrop} />}>
      <SelectionScope tracks={tracks}>
      <FlashList
        renderScrollComponent={renderScrollComponent}
        scrollEventThrottle={16}
        data={tracks}
        keyExtractor={(t) => t.key}
        contentContainerStyle={{ paddingBottom: insets.bottom + space.xl + chromeInset }}
        ListHeaderComponent={
          <>
            {pane ? null : header}
            {newest ? (
              <View style={styles.newest}>
                <SectionHeader title="Newest release" />
                <ListRow
                  leading={<Artwork uri={newest.artworkUri} label={newest.title} size={56} />}
                  title={newest.title}
                  subtitle={String(newest.year)}
                  chevron
                  onPress={() => nav.album(newest.id, newest.origin)}
                />
              </View>
            ) : null}
            <Rail
              title="Albums"
              data={albums}
              keyExtractor={albumKey}
              renderItem={({ item }) => (
                <AlbumCard
                  width={cardW}
                  title={item.title}
                  subtitle={item.year ? String(item.year) : plural(item.trackCount, 'song')}
                  artworkUri={item.artworkUri}
                  recyclingKey={albumKey(item)}
                  onPress={() => nav.album(item.id, item.origin)}
                />
              )}
            />
            {tracks.length > 0 ? <SectionHeader title="Songs" /> : null}
          </>
        }
        ListEmptyComponent={isLoading ? <Loading /> : null}
        renderItem={({ item, index }) => <TrackRow track={item} index={index} onPress={play} onMore={onMore} />}
      />
      </SelectionScope>
      </DetailColumns>
      <StatusBarScrim scrollY={scrollY} surface={<DetailGlowSurface uri={backdrop} offsetY={offsetY} />} />
      <FloatingBack />
      </SilverPageWindow>
      {artist.origin === 'remote' ? <OpenInApp path={`/artist/${params.id}`} /> : null}
    </ChromeHost>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.bg },
  newest: { paddingBottom: space.sm },
  center: { justifyContent: 'center' },
}));
