/** The phone album page's headers in the Poster and Flat player styles (Classic keeps DetailHeader). */
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useLite } from '@/core';

import { haptics } from '../haptics';
import { blend, makeStyles, radius, space, useColors } from '../theme';
import { TV_FIRST } from '../tv/FocusScope';
import { titleFont } from '../title-font';
import { Artwork } from './Artwork';
import type { DetailPane } from './DetailColumns';
import { Icon } from './Icon';
import { IconButton } from './IconButton';
import { PosterArt } from './player/PosterArt';
import { PressableScale } from './PressableScale';
import { Text } from './Text';

export type AlbumHeaderProps = {
  title: string;
  artist: string;
  onArtist: () => void;
  meta: string;
  artworkUri: string | null;
  onPlay?: () => void;
  onShuffle?: () => void;
  /** Round action buttons (download, add to playlist, share). */
  actions: ReactNode[];
  /** Set while the header has a column of its own beside the list (see DetailColumns). */
  pane?: DetailPane | null;
};

/** The cover (or the album's own poster) edge to edge, melting into the page; titles and a white Play below. */
export function PosterAlbumHeader({
  title,
  artist,
  onArtist,
  meta,
  artworkUri,
  onPlay,
  onShuffle,
  actions,
  font,
  logoUri,
  tall,
  pane,
}: AlbumHeaderProps & { font?: string; logoUri: string | null; tall: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  const window = useWindowDimensions();
  const width = pane?.width ?? window.width;
  const height = window.height;
  // A poster of the user's own is usually upright; a cover is square. In a column the titles and buttons stay on screen.
  const art = pane
    ? Math.round(Math.min(width * (tall ? 1.3 : 1), Math.max(120, (pane.height - 156) / 0.83)))
    : Math.round(tall ? Math.min(width * 1.3, height * 0.62) : Math.min(width, height * 0.62));
  const overlap = Math.round(art * 0.17);
  const shuffle = (
    <IconButton key="shuffle" icon="shuffle" label="Shuffle" variant="filled" disabled={!onShuffle} haptic onPress={() => onShuffle?.()} />
  );
  // Play stays in the middle however many buttons the album has.
  const side = [...actions.slice(0, 1), shuffle, ...actions.slice(1)];
  const half = Math.ceil(side.length / 2);
  return (
    <View style={styles.posterRoot}>
      <View style={{ height: art - overlap }}>
        <PosterArt uri={artworkUri} label={title} width={width} height={art} solidAt={art - overlap} fade={pane ? 'both' : 'down'} />
      </View>
      <View style={styles.posterText}>
        {logoUri ? (
          <View accessible accessibilityRole="header" accessibilityLabel={title} style={styles.logoBox}>
            <Image source={{ uri: logoUri }} style={StyleSheet.absoluteFill} contentFit="contain" accessibilityLabel="" />
          </View>
        ) : (
          <Text variant="title" numberOfLines={2} style={[styles.center, titleFont(font)]}>
            {title}
          </Text>
        )}
        <PressableScale onPress={onArtist} accessibilityRole="link" accessibilityLabel={`Artist ${artist}`} hitSlop={6} style={styles.full}>
          <Text variant="subheading" numberOfLines={1} style={styles.center}>
            {artist}
          </Text>
        </PressableScale>
        <Text variant="caption" numberOfLines={1} style={styles.center}>
          {meta}
        </Text>
      </View>
      <View style={[styles.posterButtons, pane && [styles.posterButtonsPane, { paddingLeft: pane.left + space.sm }]]}>
        {pane ? null : <View style={styles.leftSide}>{side.slice(0, half)}</View>}
        <PressableScale
          nativeID={TV_FIRST}
          accessibilityRole="button"
          accessibilityLabel="Play"
          accessibilityState={{ disabled: !onPlay }}
          disabled={!onPlay}
          onPress={() => {
            haptics.press();
            onPlay?.();
          }}
          style={[styles.pill, pane && styles.pillPane, !onPlay && styles.disabled]}>
          <Icon name="play" size={18} color={colors.bg} />
          <Text variant="bodyStrong" color={colors.bg}>
            Play
          </Text>
        </PressableScale>
        {pane ? side : <View style={styles.rightSide}>{side.slice(half)}</View>}
      </View>
    </View>
  );
}

/** A color fading down, a small cover in the middle, titles on the left and a round Play on the right. */
export function FlatAlbumHeader({ title, artist, onArtist, meta, artworkUri, onPlay, onShuffle, actions, top, pane }: AlbumHeaderProps & { top: string }) {
  const styles = useStyles();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const cover = pane
    ? Math.round(Math.max(88, Math.min(pane.height - insets.top - 184, pane.width - pane.left - 112, 280)))
    : Math.round(Math.min(232, width * 0.58));
  const lite = useLite();
  return (
    <View style={[styles.flatRoot, { paddingTop: insets.top + space.xxxl }, pane && { paddingTop: insets.top + space.md, gap: space.md }]}>
      {/* Beside a list the color is the whole page's (see the album page), not this column's. */}
      {pane ? null : <FlatGlow top={top} />}
      <View style={[styles.cover, lite && styles.noShadow]}>
        <Artwork uri={artworkUri} label={title} size={cover} radius={radius.sm / 2} priority="high" />
      </View>
      <View style={styles.flatText}>
        <Text variant="title" numberOfLines={2}>
          {title}
        </Text>
        <PressableScale onPress={onArtist} accessibilityRole="link" accessibilityLabel={`Artist ${artist}`} hitSlop={6} style={styles.artist}>
          <Text variant="bodyStrong" numberOfLines={1}>
            {artist}
          </Text>
        </PressableScale>
        <Text variant="caption" numberOfLines={1}>
          {meta}
        </Text>
      </View>
      <View style={styles.flatButtons}>
        <View style={styles.flatActions}>{actions}</View>
        <IconButton icon="shuffle" label="Shuffle" size={24} color={colors.textSecondary} disabled={!onShuffle} haptic onPress={() => onShuffle?.()} />
        <PressableScale
          nativeID={TV_FIRST}
          accessibilityRole="button"
          accessibilityLabel="Play"
          accessibilityState={{ disabled: !onPlay }}
          disabled={!onPlay}
          activeScale={0.92}
          onPress={() => {
            haptics.press();
            onPlay?.();
          }}
          style={[styles.round, !onPlay && styles.disabled]}>
          <Icon name="play" size={26} color={colors.onAccent} />
        </PressableScale>
      </View>
    </View>
  );
}

/** The Flat header's color, fading down into the page. */
export function FlatGlow({ top }: { top: string }) {
  const colors = useColors();
  return <LinearGradient colors={[top, blend(top, colors.bg, 0.55), colors.bg]} locations={[0, 0.55, 1]} style={StyleSheet.absoluteFill} />;
}

const useStyles = makeStyles((colors) => ({
  center: { textAlign: 'center' },
  full: { alignSelf: 'stretch' },
  disabled: { opacity: 0.4 },
  posterRoot: { paddingBottom: space.md },
  posterButtonsPane: { flexWrap: 'wrap', justifyContent: 'center', gap: space.xs, paddingHorizontal: space.sm, paddingTop: space.md },
  pillPane: { width: 96 },
  posterText: { alignItems: 'center', gap: space.xs, paddingHorizontal: space.xl },
  logoBox: { width: '78%', height: 92 },
  posterButtons: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.lg },
  leftSide: { flex: 1, flexDirection: 'row', justifyContent: 'flex-end', gap: space.xs },
  rightSide: { flex: 1, flexDirection: 'row', justifyContent: 'flex-start', gap: space.xs },
  pill: {
    width: 124,
    height: 48,
    borderRadius: radius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    backgroundColor: colors.text,
  },
  flatRoot: { paddingBottom: space.sm, gap: space.lg },
  cover: { alignSelf: 'center', shadowColor: colors.black, shadowOpacity: 0.5, shadowRadius: 24, shadowOffset: { width: 0, height: 12 }, elevation: 16 },
  noShadow: { elevation: 0, shadowOpacity: 0 },
  flatText: { paddingHorizontal: space.lg, gap: space.xs },
  artist: { alignSelf: 'flex-start', maxWidth: '100%' },
  flatButtons: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg },
  flatActions: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.xs, marginLeft: -space.sm },
  round: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
}));
