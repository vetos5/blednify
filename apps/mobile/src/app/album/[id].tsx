import { FlashList } from '@shopify/flash-list';
import { useLocalSearchParams } from 'expo-router';
import type { ReactElement, ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { albumLookKey, downloadTracks, player, useAlbum, useAlbumLook, useLookImage, type AppTrack, fileStorageSupported } from '@/core';
import { CustomizeAlbumAction } from '@/ui/components/AlbumCustomize';
import { FlatAlbumHeader, FlatGlow, PosterAlbumHeader } from '@/ui/components/AlbumHeader';
import { Backdrop } from '@/ui/components/Backdrop';
import { Artwork } from '@/ui/components/Artwork';
import { DetailColumns, useDetailPane } from '@/ui/components/DetailColumns';
import { DETAIL_GLOW_HEIGHT, DetailGlow, DetailGlowSurface, DetailHeader } from '@/ui/components/DetailHeader';
import { EmptyState } from '@/ui/components/EmptyState';
import { IconButton } from '@/ui/components/IconButton';
import { ImmersiveStatusBar } from '@/ui/components/ImmersiveStatusBar';
import { openAlbumLibraryActions } from '@/ui/components/LibraryPins';
import { Loading } from '@/ui/components/Loading';
import { ChromeHost, useChromeInset } from '@/ui/chrome';
import { DockedMiniPlayer } from '@/ui/components/MiniPlayer';
import { OpenInApp } from '@/ui/components/OpenInApp';
import { PlaylistPicker } from '@/ui/components/PlaylistPicker';
import { PrimaryButton } from '@/ui/components/PrimaryButton';
import { ServerUnreachable } from '@/ui/components/ServerUnreachable';
import { openShare } from '@/ui/components/ShareSheet';
import { FloatingBack } from '@/ui/components/ScreenHeader';
import { SilverPageWindow } from '@/ui/components/SilverWindow';
import { StatusBarScrim, useScrimScroll } from '@/ui/components/StatusBarScrim';
import { openTrackActions } from '@/ui/components/TrackActions';
import { SelectionScope } from '@/ui/components/SelectionScope';
import { TrackRow, TrackTableHeader } from '@/ui/components/TrackRow';
import { humanDuration, plural } from '@/ui/format';
import { haptics } from '@/ui/haptics';
import { useIsWide } from '@/ui/layout';
import { useLook, usePlayerStyle } from '@/ui/look';
import { goBack, nav, parseOrigin } from '@/ui/nav';
import { showSheet, showToast, type SheetAnchor } from '@/ui/overlay';
import { useTitleFonts } from '@/ui/title-font';
import { makeStyles, PaletteScope, radius, space, useColors } from '@/ui/theme';
import { useHeldDuringTransition } from '@/ui/transition';
import { isTv } from '@/ui/tv/tv';

const onMore = (track: AppTrack, _i: number, anchor?: SheetAnchor, select?: () => void) => openTrackActions(track, { hideAlbum: true, anchor, select });

const MENU_SIZE = 40;

export default function AlbumScreen() {
  const styles = useStyles();
  const params = useLocalSearchParams<{ id: string; origin?: string }>();
  const origin = parseOrigin(params.origin);
  const insets = useSafeAreaInsets();
  const pane = useDetailPane();
  const { scrollY, offsetY, renderScrollComponent } = useScrimScroll(pane ? 0 : DETAIL_GLOW_HEIGHT);
  const chromeInset = useChromeInset('detail');
  // What's cached draws on the first frame; anything fetched mid-slide waits until the push has finished.
  const { album, tracks, isLoading, unreachable, retry } = useHeldDuringTransition(useAlbum(params.id, origin));
  // The Poster and Flat styles have their own phone header; the wide layout keeps its structure and only takes colors.
  const style = usePlayerStyle();
  const wide = useIsWide();
  const silver = useColors().silver;
  const header = wide || silver || (style !== 'poster' && style !== 'flat') ? null : style;
  const lookKey = header === 'poster' && album ? albumLookKey(album.origin, album.id) : null;
  const custom = useAlbumLook(lookKey);
  const posterUri = useLookImage(custom?.poster);
  const logoUri = useLookImage(custom?.logo);
  useTitleFonts();
  const artworkUri = posterUri ?? album?.artworkUri ?? null;
  const look = useLook({ uri: artworkUri, label: album?.title ?? '', place: 'album', accent: custom?.accent });

  const openMenu = () => {
    if (!album) return;
    const extra = lookKey ? <CustomizeAlbumAction album={{ key: lookKey, title: album.title, artworkUri: album.artworkUri }} /> : null;
    openAlbumLibraryActions(album, undefined, extra);
  };
  // On a phone the menu floats across from the back button (at the header column's far edge when turned: in the row
  // of actions it wrapped under the mini player, where it could not be pressed). Wide and windowed layouts have it
  // among the actions.
  const floatingMenu = !wide && !silver;

  // One tree for every state: the theme backdrop, chrome and back button mount once, so the album
  // arriving (often mid-transition on a first visit) only adds the list instead of rebuilding the screen.
  let body;
  if (album) {
    const play = (index: number) => {
      haptics.tap();
      player.playTracks(tracks, index);
    };
    const remoteMissing = tracks.filter((t) => (t.origin === 'remote' || t.network) && !t.localUri);
    const meta = [album.year, plural(album.trackCount || tracks.length, 'song'), album.durationMs > 0 ? humanDuration(album.durationMs) : null]
      .filter(Boolean)
      .join(' · ');
    const onPlay = tracks.length ? () => player.playTracks(tracks, 0) : undefined;
    const onShuffle = tracks.length ? () => player.playTracks(tracks, undefined, { shuffle: true }) : undefined;
    // Filled circles everywhere but the Flat header, which keeps its row of actions bare.
    const variant = header === 'flat' ? 'plain' : 'filled';
    const actions: ReactElement[] = [];
    if (fileStorageSupported && remoteMissing.length > 0) {
      actions.push(
        <IconButton
          key="download"
          icon="arrow-down-circle-outline"
          label="Download album"
          variant={variant}
          haptic
          onPress={() => {
            downloadTracks(remoteMissing);
            showToast(`Downloading ${plural(remoteMissing.length, 'song')}`);
          }}
        />,
      );
    }
    actions.push(
      <IconButton
        key="add"
        icon="add-circle-outline"
        label="Add album to playlist"
        variant={variant}
        disabled={!tracks.length}
        onPress={() => showSheet(<PlaylistPicker tracks={tracks} />)}
      />,
    );
    if (origin === 'remote' && !isTv) {
      actions.push(
        <IconButton
          key="share"
          icon="share-outline"
          label="Share album"
          variant={variant}
          onPress={() => openShare({ target: { kind: 'album', id: album.id }, title: album.title, subtitle: album.artist, artworkUri: album.artworkUri })}
        />,
      );
    }
    if (!floatingMenu) actions.push(<IconButton key="menu" icon="ellipsis-horizontal" label="Album options" variant={variant} onPress={openMenu} />);
    const shared = {
      title: album.title,
      artist: album.artist,
      onArtist: () => nav.artist(album.artistId, album.origin),
      meta,
      artworkUri,
      onPlay,
      onShuffle,
      actions: actions as ReactNode[],
      pane,
    };
    const headerView =
      header === 'poster' ? (
        <PosterAlbumHeader {...shared} font={custom?.font} logoUri={logoUri} tall={!!posterUri} />
      ) : header === 'flat' ? (
        <FlatAlbumHeader {...shared} top={look.top ?? '#202024'} />
      ) : (
        <DetailHeader
          renderArtwork={(size) => <Artwork uri={album.artworkUri} label={album.title} size={size} radius={radius.lg} priority="high" />}
          backdropUri={album.artworkUri}
          eyebrow={origin === 'local' ? 'Album · On this device' : 'Album'}
          title={album.title}
          subtitle={album.artist}
          onSubtitlePress={shared.onArtist}
          meta={meta}
          onPlay={onPlay}
          onShuffle={onShuffle}
          pane={pane}
          actions={<>{actions}</>}>
          {tracks.length ? <TrackTableHeader /> : null}
        </DetailHeader>
      );
    body = (
      <DetailColumns
        pane={pane}
        header={headerView}
        bleed={header === 'poster'}
        backdrop={header === 'flat' ? <FlatGlow top={look.top ?? '#202024'} /> : header === 'poster' || look.palette ? null : <DetailGlow uri={album.artworkUri} />}>
      <SelectionScope tracks={tracks}>
      <FlashList
        renderScrollComponent={renderScrollComponent}
        scrollEventThrottle={16}
        data={tracks}
        keyExtractor={(t) => t.key}
        contentContainerStyle={{ paddingBottom: insets.bottom + space.xl + chromeInset }}
        ListHeaderComponent={pane ? null : headerView}
        ListEmptyComponent={isLoading ? <View style={styles.listLoading}><Loading /></View> : null}
        renderItem={({ item, index }) => <TrackRow track={item} index={index} onPress={play} onMore={onMore} leading="number" showDuration />}
      />
      </SelectionScope>
      </DetailColumns>
    );
  } else if (isLoading) {
    body = <Loading />;
  } else if (unreachable) {
    // Offline with nothing downloaded from it: the album isn't gone, the server just can't be reached.
    body = (
      <View style={[styles.fill, styles.center]}>
        <ServerUnreachable reason={unreachable} message="This album opens once the server is back. Downloaded songs play offline." retry={retry} />
      </View>
    );
  } else {
    body = (
      <View style={[styles.fill, styles.center]}>
        <EmptyState icon="disc-outline" title="Album not found" message="It may have been removed from the server or this device.">
          <PrimaryButton label="Go back" variant="surface" onPress={goBack} />
        </EmptyState>
      </View>
    );
  }

  return (
    <ChromeHost overlay={<DockedMiniPlayer />}>
      {header === 'poster' ? <ImmersiveStatusBar /> : null}
      <PaletteScope value={look.palette}>
        <Page tinted={look.palette !== null || header !== null}>
          <SilverPageWindow title="Album">
            {body}
            <StatusBarScrim
              scrollY={scrollY}
              surface={
                look.palette || header ? <Fill /> : album ? <DetailGlowSurface uri={album.artworkUri} offsetY={offsetY} /> : undefined
              }
            />
            <FloatingBack />
            {floatingMenu && album ? (
              <View style={[styles.menu, { top: insets.top + space.xs }, pane ? { left: pane.width - MENU_SIZE - space.md } : styles.menuRight]}>
                <IconButton
                  icon="ellipsis-horizontal"
                  label="Album options"
                  variant="scrim"
                  diameter={MENU_SIZE}
                  onPress={openMenu}
                />
              </View>
            ) : null}
          </SilverPageWindow>
        </Page>
      </PaletteScope>
      {origin === 'remote' && album ? <OpenInApp path={`/album/${params.id}`} /> : null}
    </ChromeHost>
  );
}

/** The page's ground: its own color where it has one, else the theme's backdrop. */
function Page({ tinted, children }: { tinted: boolean; children: ReactNode }) {
  return (
    <>
      {tinted ? <Fill /> : <Backdrop />}
      {children}
    </>
  );
}

function Fill() {
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: useColors().bg }]} />;
}

const useStyles = makeStyles(() => ({
  fill: { flex: 1 },
  center: { justifyContent: 'center' },
  listLoading: { paddingVertical: space.xxxl, alignItems: 'center' },
  menu: { position: 'absolute', zIndex: 10 },
  menuRight: { right: space.md },
}));
