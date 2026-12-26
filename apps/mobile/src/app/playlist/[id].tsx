import { FlashList } from '@shopify/flash-list';
import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { downloadTracks, player, usePlaylist, type AppTrack, fileStorageSupported } from '@/core';
import { Backdrop } from '@/ui/components/Backdrop';
import { DETAIL_GLOW_HEIGHT, DetailGlowSurface, DetailHeader } from '@/ui/components/DetailHeader';
import { EmptyState } from '@/ui/components/EmptyState';
import { IconButton } from '@/ui/components/IconButton';
import { Loading } from '@/ui/components/Loading';
import { ChromeHost, useChromeInset } from '@/ui/chrome';
import { DockedMiniPlayer } from '@/ui/components/MiniPlayer';
import { openPlaylistActions } from '@/ui/components/PlaylistActions';
import { PlaylistArtwork } from '@/ui/components/PlaylistArtwork';
import { PrimaryButton } from '@/ui/components/PrimaryButton';
import { FloatingBack } from '@/ui/components/ScreenHeader';
import { SilverPageWindow } from '@/ui/components/SilverWindow';
import { StatusBarScrim, useScrimScroll } from '@/ui/components/StatusBarScrim';
import { openTrackActions } from '@/ui/components/TrackActions';
import { SelectionScope } from '@/ui/components/SelectionScope';
import { TrackRow, TrackTableHeader } from '@/ui/components/TrackRow';
import { humanDuration, plural } from '@/ui/format';
import { haptics } from '@/ui/haptics';
import { goBack } from '@/ui/nav';
import { showToast, type SheetAnchor } from '@/ui/overlay';
import { useAfter } from '@/ui/useAfter';
import { makeStyles, radius, space } from '@/ui/theme';
import { t, tn } from '@/i18n';

export default function PlaylistScreen() {
  const styles = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { scrollY, offsetY, renderScrollComponent } = useScrimScroll(DETAIL_GLOW_HEIGHT);
  const chromeInset = useChromeInset('detail');
  const { playlist, tracks } = usePlaylist(id);
  const settled = useAfter(500);

  if (!playlist) {
    return (
      <View style={styles.root}>
        <Backdrop />
        {settled ? (
          <View style={[styles.root, styles.center]}>
            <EmptyState icon="list-outline" title={t('Playlist not found')} message={t('It may have been deleted.')}>
              <PrimaryButton label={t('Go back')} variant="surface" onPress={goBack} />
            </EmptyState>
          </View>
        ) : (
          <Loading />
        )}
        <FloatingBack />
      </View>
    );
  }

  const play = (index: number) => {
    haptics.tap();
    player.playTracks(tracks, index);
  };
  const onMore = (track: AppTrack, index: number, anchor?: SheetAnchor, select?: () => void) =>
    openTrackActions(track, { playlist: { id: playlist.id, index }, anchor, select });
  const totalMs = tracks.reduce((sum, t) => sum + t.durationMs, 0);
  const remoteMissing = tracks.filter((t) => t.origin === 'remote' && !t.localUri);
  const cover = playlist.artworkUris;

  return (
    <ChromeHost overlay={<DockedMiniPlayer />}>
      <Backdrop />
      <SilverPageWindow title={t(t('Playlist'))}>
      <SelectionScope tracks={tracks} playlistId={playlist.id}>
      <FlashList
        renderScrollComponent={renderScrollComponent}
        scrollEventThrottle={16}
        data={tracks}
        keyExtractor={(t, i) => `${i}:${t.key}`}
        contentContainerStyle={{ paddingBottom: insets.bottom + space.xl + chromeInset }}
        ListHeaderComponent={
          <DetailHeader
            renderArtwork={(size) => <PlaylistArtwork uris={cover} name={playlist.name} size={size} radius={radius.lg} />}
            backdropUri={cover[0]}
            eyebrow={t('Playlist')}
            title={playlist.name}
            meta={tracks.length ? `${plural(tracks.length, 'song')} · ${humanDuration(totalMs)}` : t('Empty playlist')}
            onPlay={tracks.length ? () => player.playTracks(tracks, 0) : undefined}
            onShuffle={tracks.length ? () => player.playTracks(tracks, undefined, { shuffle: true }) : undefined}
            actions={
              <>
                {fileStorageSupported && remoteMissing.length > 0 ? (
                  <IconButton
                    icon="arrow-down-circle-outline"
                    label={t('Download playlist')}
                    variant="filled"
                    haptic
                    onPress={() => {
                      downloadTracks(remoteMissing);
                      showToast(tn('Downloading {count} song', 'Downloading {count} songs', remoteMissing.length));
                    }}
                  />
                ) : null}
                <IconButton
                  icon="ellipsis-horizontal"
                  label={t('Playlist options')}
                  variant="filled"
                  onPress={() => openPlaylistActions(playlist, { onDeleted: goBack, tracks })}
                />
              </>
            }>
            {tracks.length ? <TrackTableHeader album /> : null}
          </DetailHeader>
        }
        ListEmptyComponent={
          <EmptyState icon="musical-notes-outline" title={t('No songs yet')} message={t('Long-press any song and choose “Add to playlist”.')} />
        }
        renderItem={({ item, index }) => <TrackRow track={item} index={index} onPress={play} onMore={onMore} subtitle="artist-album" />}
      />
      </SelectionScope>
      <StatusBarScrim scrollY={scrollY} surface={<DetailGlowSurface uri={cover[0]} offsetY={offsetY} />} />
      <FloatingBack />
      </SilverPageWindow>
    </ChromeHost>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { justifyContent: 'center' },
}));
