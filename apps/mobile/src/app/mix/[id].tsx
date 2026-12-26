import { FlashList } from '@shopify/flash-list';
import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { addToPlaylist, createPlaylist, downloadTracks, fileStorageSupported, player, useMix, type AppTrack } from '@/core';
import { attempt } from '@/ui/actions';
import { Backdrop } from '@/ui/components/Backdrop';
import { DetailColumns, useDetailPane } from '@/ui/components/DetailColumns';
import { DETAIL_GLOW_HEIGHT, DetailGlow, DetailGlowSurface, DetailHeader } from '@/ui/components/DetailHeader';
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

/** A "Made for you" mix (core/mixes.ts): built from listening stats, so it changes as you listen. */
export default function MixScreen() {
  const styles = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const pane = useDetailPane();
  const { scrollY, offsetY, renderScrollComponent } = useScrimScroll(pane ? 0 : DETAIL_GLOW_HEIGHT);
  const chromeInset = useChromeInset('detail');
  const mix = useMix(id);
  const settled = useAfter(800);

  if (!mix) {
    return (
      <View style={styles.root}>
        <Backdrop />
        {settled ? (
          <View style={[styles.root, styles.center]}>
            <EmptyState icon="sparkles" title="Nothing here yet" message="This mix fills up as you listen.">
              <PrimaryButton label="Go back" variant="surface" onPress={goBack} />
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
  const remoteMissing = tracks.filter((t) => (t.origin === 'remote' || t.network) && !t.localUri);
  const cover = tracks.map((t) => t.artworkUri).filter((u): u is string => !!u);
  const save = async () => {
    const pid = await attempt(createPlaylist(mix.title));
    if (!pid) return;
    if (await attempt(addToPlaylist(pid, tracks).then(() => true), `Saved as “${mix.title}”`)) nav.playlist(pid);
  };

  const header = (
    <DetailHeader
      pane={pane}
      renderArtwork={(size) => <PlaylistArtwork uris={cover} name={mix.title} size={size} radius={radius.lg} />}
      backdropUri={cover[0]}
      eyebrow="Made for you"
      title={mix.title}
      subtitle={mix.description}
      meta={`${plural(tracks.length, 'song')} · ${humanDuration(totalMs)}`}
      onPlay={() => player.playTracks(tracks, 0)}
      onShuffle={() => player.playTracks(tracks, undefined, { shuffle: true })}
      actions={
        <>
          {fileStorageSupported && remoteMissing.length > 0 ? (
            <IconButton
              icon="arrow-down-circle-outline"
              label="Download mix"
              variant="filled"
              haptic
              onPress={() => {
                downloadTracks(remoteMissing);
                showToast(`Downloading ${plural(remoteMissing.length, 'song')}`);
              }}
            />
          ) : null}
          <IconButton icon="add-circle-outline" label="Save as playlist" variant="filled" haptic onPress={() => void save()} />
        </>
      }>
      <TrackTableHeader album />
    </DetailHeader>
  );

  return (
    <ChromeHost overlay={<DockedMiniPlayer />}>
      <Backdrop />
      <SilverPageWindow title="Made for you">
      <DetailColumns pane={pane} header={header} backdrop={<DetailGlow uri={cover[0]} />}>
      <SelectionScope tracks={tracks}>
      <FlashList
        renderScrollComponent={renderScrollComponent}
        scrollEventThrottle={16}
        data={tracks}
        keyExtractor={(t) => t.key}
        contentContainerStyle={{ paddingBottom: insets.bottom + space.xl + chromeInset }}
        ListHeaderComponent={pane ? null : header}
        renderItem={({ item, index }) => <TrackRow track={item} index={index} onPress={play} onMore={onMore} subtitle="artist-album" />}
      />
      </SelectionScope>
      </DetailColumns>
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
