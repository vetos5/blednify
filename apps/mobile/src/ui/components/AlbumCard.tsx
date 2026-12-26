import { memo, useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { useLite } from '@/core';

import { contextMenu } from '../desktop/web';
import type { SheetAnchor } from '../overlay';
import { gradientFill, makeStyles, METAL_FRAME_ANGLE, metalOf, radius, space, useColors } from '../theme';
import { Icon } from './Icon';
import { Artwork } from './Artwork';
import { PressableScale } from './PressableScale';
import { Text } from './Text';
import { spokenLabel } from '../a11y';
import { t } from '@/i18n';

export type AlbumCardProps = {
  title: string;
  subtitle?: string;
  artworkUri: string | null;
  /** Fixed width for rails; omit inside grids to fill the column. */
  width?: number;
  round?: boolean;
  /**
   * A song rather than an album or artist: tapping plays it instead of opening a page, so the cover carries a small
   * play badge and the spoken label starts with "Play", which tells song cards apart from album cards in a rail.
   */
  song?: boolean;
  recyclingKey?: string;
  /** Draws the cover instead of `artworkUri` (a mix's collage); gets the card width. */
  renderArtwork?: (size: number | undefined) => ReactNode;
  onPress: () => void;
  /** Long-press, or right-click in the wide layout (with the cursor position). */
  onLongPress?: (anchor?: SheetAnchor) => void;
};

function AlbumCardImpl({ title, subtitle, artworkUri, width, round, song, recyclingKey, renderArtwork, onPress, onLongPress }: AlbumCardProps) {
  const styles = useStyles();
  const colors = useColors();
  const lite = useLite();
  const label = subtitle ? `${title}, ${subtitle}` : title;
  const [hovered, setHovered] = useState(false);
  // Silver: covers sit in a metal frame, inside the card's width.
  const frame = colors.silver ? FRAME_PAD + FRAME_EDGE : 0;
  const artWidth = width === undefined ? undefined : width - frame * 2;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={spokenLabel(song ? t('Play {name}', { name: label }) : label)}
      accessibilityHint={song && onLongPress ? t('Long press for more options') : undefined}
      onPress={onPress}
      onLongPress={onLongPress ? () => onLongPress() : undefined}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      {...contextMenu(onLongPress)}
      style={[styles.card, width !== undefined ? { width } : styles.flex]}>
      <View style={[styles.art, frame > 0 && styles.framed, round && styles.round, hovered && styles.artHover]}>
        {renderArtwork ? (
          renderArtwork(artWidth)
        ) : (
          <Artwork uri={artworkUri} label={title} size={artWidth} round={round} radius={frame ? 2 : radius.md} recyclingKey={recyclingKey} />
        )}
        {song ? (
          <View style={[styles.badge, lite && styles.flat]}>
            <Icon name="play" size={16} color={colors.onAccent} />
          </View>
        ) : null}
      </View>
      <View style={[styles.meta, round && styles.center]}>
        <Text variant="bodyStrong" numberOfLines={1} style={round && styles.centerText}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="caption" numberOfLines={1} style={round && styles.centerText}>
            {subtitle}
          </Text>
        ) : null}
      </View>
    </PressableScale>
  );
}

const FRAME_PAD = 3;
const FRAME_EDGE = 1.5;

export const AlbumCard = memo(AlbumCardImpl);

const useStyles = makeStyles((colors) => ({
  card: { gap: space.sm },
  // Web hover: the cover lifts a little (transition is a no-op on native, where hover never fires).
  art: { borderRadius: radius.md, transitionProperty: 'transform, box-shadow', transitionDuration: '180ms' } as object,
  framed: { padding: FRAME_PAD, borderWidth: FRAME_EDGE, borderRadius: 6, borderColor: metalOf(colors).edge, ...gradientFill(metalOf(colors).frame, METAL_FRAME_ANGLE) },
  round: { borderRadius: 999 },
  artHover: {
    transform: [{ translateY: -3 }],
    shadowColor: colors.black,
    shadowOpacity: 0.45,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 10 },
  },
  badge: {
    position: 'absolute',
    right: space.sm,
    bottom: space.sm,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: 2,
    backgroundColor: colors.accent,
    shadowColor: colors.black,
    shadowOpacity: 0.35,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  flat: { elevation: 0 },
  flex: { flex: 1 },
  meta: { gap: 2 },
  center: { alignItems: 'center' },
  centerText: { textAlign: 'center' },
}));
