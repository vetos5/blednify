import { FlashList } from '@shopify/flash-list';
import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { downloadTracks, fileStorageSupported, player, useServerPlaylist, useSettings, type AppTrack } from '@/core';
import { Backdrop } from '@/ui/components/Backdrop';
import { DETAIL_GLOW_HEIGHT, DetailGlowSurface, DetailHeader } from '@/ui/components/DetailHeader';
import { EmptyState } from '@/ui/components/EmptyState';
import { IconButton } from '@/ui/components/IconButton';
import { Loading } from '@/ui/components/Loading';
import { ChromeHost, useChromeInset } from '@/ui/chrome';
import { DockedMiniPlayer } from '@/ui/components/MiniPlayer';
import { saveServerPlaylistCopyAndTell } from '@/ui/components/PlaylistActions';
import { PlaylistArtwork } from '@/ui/components/PlaylistArtwork';
import { PlaylistPicker } from '@/ui/components/PlaylistPicker';
import { PrimaryButton } from '@/ui/components/PrimaryButton';
import { FloatingBack } from '@/ui/components/ScreenHeader';
import { SilverPageWindow } from '@/ui/components/SilverWindow';
import { ServerUnreachable } from '@/ui/components/ServerUnreachable';
import { StatusBarScrim, useScrimScroll } from '@/ui/components/StatusBarScrim';
import { openTrackActions } from '@/ui/components/TrackActions';
import { SelectionScope } from '@/ui/components/SelectionScope';
import { TrackRow, TrackTableHeader } from '@/ui/components/TrackRow';
import { humanDuration, plural } from '@/ui/format';
import { haptics } from '@/ui/haptics';
import { goBack } from '@/ui/nav';
import { showSheet, showToast, type SheetAnchor } from '@/ui/overlay';
import { makeStyles, radius, space } from '@/ui/theme';
import { useHeldDuringTransition } from '@/ui/transition';
import { t, tn } from '@/i18n';

// Read-only: the songs' own actions, but nothing that edits the playlist (it lives on the server).
const onMore = (track: AppTrack, _i: number, anchor?: SheetAnchor, select?: () => void) => openTrackActions(track, { anchor, select });

/** A playlist kept on the Subsonic server (Navidrome…): play, shuffle, download, or save a copy on the phone. */
export default function ServerPlaylistScreen() {
  const styles = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { scrollY, offsetY, renderScrollComponent } = useScrimScroll(DETAIL_GLOW_HEIGHT);
  const chromeInset = useChromeInset('detail');
  const { subsonic } = useSettings();
  const { playlist, tracks, isLoading, unreachable, retry } = useHeldDuringTransition(useServerPlaylist(id));
  const cover = playlist?.artworkUris ?? [];

  let body;
  if (playlist) {
    const play = (index: number) => {
      haptics.tap();
      player.playTracks(tracks, index);
    };
    // Once each: a song the playlist holds twice downloads once.
    const remoteMissing = [...new Map(tracks.filter((t) => t.origin === 'remote' && !t.localUri).map((t) => [t.key, t])).values()];
    const count = tracks.length || playlist.trackCount;
    const durationMs = playlist.durationMs || tracks.reduce((sum, t) => sum + t.durationMs, 0);
    const meta = count ? [plural(count, 'song'), durationMs > 0 ? humanDuration(durationMs) : null].filter(Boolean).join(' · ') : t('Empty playlist');
    const byOther = playlist.owner && playlist.owner !== subsonic?.user ? t('By {owner}', { owner: playlist.owner }) : undefined;
    body = (
      <SelectionScope tracks={tracks}>
      <FlashList
        renderScrollComponent={renderScrollComponent}
        scrollEventThrottle={16}
        data={tracks}
        // A server playlist may hold the same song twice.
        keyExtractor={(t, i) => `${i}:${t.key}`}
        contentContainerStyle={{ paddingBottom: insets.bottom + space.xl + chromeInset }}
        ListHeaderComponent={
          <DetailHeader
            renderArtwork={(size) => <PlaylistArtwork uris={cover} name={playlist.name} size={size} radius={radius.lg} />}
            backdropUri={cover[0]}
            eyebrow={t('Playlist · On your server')}
            title={playlist.name}
            subtitle={playlist.comment ?? byOther}
            meta={playlist.comment && byOther ? `${byOther} · ${meta}` : meta}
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
                  icon="copy-outline"
                  label={t('Save a copy')}
                  variant="filled"
                  disabled={!tracks.length}
                  onPress={() => void saveServerPlaylistCopyAndTell(playlist)}
                />
                <IconButton
                  icon="add"
                  label={t('Add songs to playlist')}
                  variant="filled"
                  disabled={!tracks.length}
                  onPress={() => showSheet(<PlaylistPicker tracks={tracks} />)}
                />
              </>
            }>
            {tracks.length ? <TrackTableHeader album /> : null}
          </DetailHeader>
        }
        ListEmptyComponent={
          isLoading ? (
            <View style={styles.listLoading}>
              <Loading />
            </View>
          ) : unreachable ? (
            <ServerUnreachable reason={unreachable} message={t('Its songs show up once the server is back. Downloaded songs play offline.')} retry={retry} />
          ) : (
            <EmptyState icon="musical-notes-outline" title={t('No songs')} message={t('This playlist is empty on the server.')} />
          )
        }
        renderItem={({ item, index }) => <TrackRow track={item} index={index} onPress={play} onMore={onMore} subtitle="artist-album" />}
      />
      </SelectionScope>
    );
  } else if (isLoading) {
    body = <Loading />;
  } else if (unreachable) {
    body = (
      <View style={[styles.fill, styles.center]}>
        <ServerUnreachable reason={unreachable} message={t('This playlist opens once the server is back. Downloaded songs play offline.')} retry={retry} />
      </View>
    );
  } else {
    body = (
      <View style={[styles.fill, styles.center]}>
        <EmptyState icon="list-outline" title={t('Playlist not found')} message={t('It may have been deleted on the server.')}>
          <PrimaryButton label={t('Go back')} variant="surface" onPress={goBack} />
        </EmptyState>
      </View>
    );
  }

  return (
    <ChromeHost overlay={<DockedMiniPlayer />}>
      <Backdrop />
      <SilverPageWindow title={t('Playlist')}>
      {body}
      <StatusBarScrim scrollY={scrollY} surface={playlist ? <DetailGlowSurface uri={cover[0]} offsetY={offsetY} /> : undefined} />
      <FloatingBack />
      </SilverPageWindow>
    </ChromeHost>
  );
}

const useStyles = makeStyles(() => ({
  fill: { flex: 1 },
  center: { justifyContent: 'center' },
  listLoading: { paddingVertical: space.xxxl, alignItems: 'center' },
}));
