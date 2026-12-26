import { FlashList } from '@shopify/flash-list';
import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { addToPlaylist, createPlaylist, downloadTracks, fileStorageSupported, player, useMix, type AppTrack } from '@/core';
import { attempt } from '@/ui/actions';
import { Backdrop } from '@/ui/components/Backdrop';
import { DETAIL_GLOW_HEIGHT, DetailGlowSurface, DetailHeader } from '@/ui/components/DetailHeader';
import { EmptyState } from '@/ui/components/EmptyState';
import { IconButton } from '@/ui/components/IconButton';
import { Loading } from '@/ui/components/Loading';
import { ChromeHost, useChromeInset } from '@/ui/chrome';
import { DockedMiniPlayer } from '@/ui/components/MiniPlayer';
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
import { goBack, nav } from '@/ui/nav';
import { showToast, type SheetAnchor } from '@/ui/overlay';
import { useAfter } from '@/ui/useAfter';
import { makeStyles, radius, space } from '@/ui/theme';
import { t, tn } from '@/i18n';

/** A "Made for you" mix (core/mixes.ts): built from listening stats, so it changes as you listen. */
export default function MixScreen() {
  const styles = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { scrollY, offsetY, renderScrollComponent } = useScrimScroll(DETAIL_GLOW_HEIGHT);
  const chromeInset = useChromeInset('detail');
  const mix = useMix(id);
  const settled = useAfter(800);

  if (!mix) {
    return (
      <View style={styles.root}>
        <Backdrop />
        {settled ? (
          <View style={[styles.root, styles.center]}>
            <EmptyState icon="sparkles" title={t('Nothing here yet')} message={t('This mix fills up as you listen.')}>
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

  const { tracks } = mix;
  const play = (index: number) => {
    haptics.tap();
    player.playTracks(tracks, index);
  };
  const onMore = (track: AppTrack, _index: number, anchor?: SheetAnchor, select?: () => void) => openTrackActions(track, { anchor, select });
  const totalMs = tracks.reduce((sum, t) => sum + t.durationMs, 0);
  const remoteMissing = tracks.filter((t) => t.origin === 'remote' && !t.localUri);
  const cover = tracks.map((t) => t.artworkUri).filter((u): u is string => !!u);
  const save = async () => {
    const pid = await attempt(createPlaylist(t(mix.title)));
    if (!pid) return;
    if (await attempt(addToPlaylist(pid, tracks).then(() => true), t('Saved as “{name}”', { name: t(mix.title) }))) nav.playlist(pid);
  };

  return (
    <ChromeHost overlay={<DockedMiniPlayer />}>
      <Backdrop />
      <SilverPageWindow title={t(t('Made for you'))}>
      <SelectionScope tracks={tracks}>
      <FlashList
        renderScrollComponent={renderScrollComponent}
        scrollEventThrottle={16}
        data={tracks}
        keyExtractor={(t) => t.key}
        contentContainerStyle={{ paddingBottom: insets.bottom + space.xl + chromeInset }}
        ListHeaderComponent={
          <DetailHeader
            renderArtwork={(size) => <PlaylistArtwork uris={cover} name={t(mix.title)} size={size} radius={radius.lg} />}
            backdropUri={cover[0]}
            eyebrow={t('Made for you')}
            title={t(mix.title)}
            subtitle={t(mix.description)}
            meta={`${plural(tracks.length, 'song')} · ${humanDuration(totalMs)}`}
            onPlay={() => player.playTracks(tracks, 0)}
            onShuffle={() => player.playTracks(tracks, undefined, { shuffle: true })}
            actions={
              <>
                {fileStorageSupported && remoteMissing.length > 0 ? (
                  <IconButton
                    icon="arrow-down-circle-outline"
                    label={t('Download mix')}
                    variant="filled"
                    haptic
                    onPress={() => {
                      downloadTracks(remoteMissing);
                      showToast(tn('Downloading {count} song', 'Downloading {count} songs', remoteMissing.length));
                    }}
                  />
                ) : null}
                <IconButton icon="add-circle-outline" label={t('Save as playlist')} variant="filled" haptic onPress={() => void save()} />
              </>
            }>
            <TrackTableHeader album />
          </DetailHeader>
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
