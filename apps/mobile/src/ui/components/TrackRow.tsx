import { useNetworkUnavailable } from '@/core/sources/runtime';
import { memo, useContext } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { formatDuration, useIsLiked, usePlayer, type AppTrack } from '@/core';

import { Pressable as WebPressable } from '../desktop/web';
import { haptics } from '../haptics';
import { useIsWide, usesFinePointer } from '../layout';
import { nav } from '../nav';
import type { SheetAnchor } from '../overlay';
import { selectRangeTo, SelectionScopeContext, startSelection, toggleSelection, useRowSelection } from '../selection';
import { makeStyles, space, TRACK_ROW_HEIGHT, useColors } from '../theme';
import { Artwork } from './Artwork';
import { Equalizer } from './Equalizer';
import { Icon } from './Icon';
import { LikeButton } from './LikeButton';
import { SelectCheck } from './SelectCheck';
import { Text } from './Text';
import { trackRowLabel } from '../now-playing-label';
import { isTv } from '../tv/tv';

export type TrackRowProps = {
  track: AppTrack;
  index: number;
  onPress: (index: number) => void;
  /**
   * `anchor` is set when opened by a right-click in the wide layout. `select` starts selecting songs with this one
   * selected, when the row's list can be selected from: pass it on to the action sheet's "Select".
   */
  onMore?: (track: AppTrack, index: number, anchor?: SheetAnchor, select?: () => void) => void;
  /** `number` shows the album track number instead of artwork. */
  leading?: 'artwork' | 'number';
  subtitle?: 'artist' | 'artist-album';
  showDuration?: boolean;
};

const ARTWORK = 48;

function TrackRowImpl(props: TrackRowProps) {
  return useIsWide() ? <WideTrackRow {...props} /> : <PhoneTrackRow {...props} />;
}

function PhoneTrackRow({ track, index, onPress, onMore, leading = 'artwork', subtitle = 'artist', showDuration }: TrackRowProps) {
  const styles = useStyles();
  const colors = useColors();
  // 0 = not current, 1 = current & paused, 2 = current & playing. Primitive selector ⇒ only affected rows re-render.
  const state = usePlayer((s) => (s.current?.key === track.key ? (s.isPlaying ? 2 : 1) : 0));
  const isCurrent = state > 0;
  // The list this row belongs to may be selected from (null: not selectable). 0: not selecting, 1: selecting, 2: selected.
  const scope = useContext(SelectionScopeContext);
  const sel = useRowSelection(scope, track.key);
  const select = scope === null ? undefined : () => startSelection(scope, track.key);
  const downloaded = (track.origin === 'remote' || track.network) && track.localUri !== null;
  const unavailable = useNetworkUnavailable(track.network?.source) && !downloaded;
  const sub = subtitle === 'artist-album' && track.album ? `${track.artist} · ${track.album}` : track.artist;

  return (
    // The "more" button is a sibling of the row's main button, not nested in it: nested buttons are
    // unreachable with a screen reader on web.
    <View style={[styles.row, sel === 2 && styles.rowSelected]}>
    <Pressable
      accessibilityRole={sel > 0 ? 'checkbox' : 'button'}
      accessibilityState={sel > 0 ? { checked: sel === 2 } : undefined}
      // The playing bars are decorative; the row itself says it is the current song.
      accessibilityLabel={trackRowLabel(track.title, track.artist, state, Platform.OS === 'web')}
      onPress={() => {
        if (scope !== null && sel > 0) {
          haptics.select();
          toggleSelection(scope, track.key);
        } else onPress(index);
      }}
      // A long-press starts selecting songs (and toggles one while selecting); a list that can't be selected from opens the sheet.
      // On TV the Menu key and a held OK are that long press, and they open the sheet (which has "Select").
      onLongPress={
        isTv && onMore && sel === 0
          ? () => onMore(track, index, undefined, select)
          : scope !== null
          ? () => {
              if (sel > 0) {
                haptics.select();
                toggleSelection(scope, track.key);
              } else {
                haptics.tap();
                Keyboard.dismiss();
                startSelection(scope, track.key);
              }
            }
          : onMore
            ? () => onMore(track, index)
            : undefined
      }
      delayLongPress={320}
      android_ripple={{ color: colors.ripple }}
      style={({ pressed }) => [styles.main, pressed && styles.pressed]}>
      {sel > 0 ? (
        <Animated.View entering={FadeIn.duration(140)} exiting={FadeOut.duration(100)}>
          <SelectCheck checked={sel === 2} />
        </Animated.View>
      ) : null}
      {leading === 'artwork' ? (
        <View>
          <Artwork uri={track.artworkUri} label={track.album || track.title} size={ARTWORK} recyclingKey={track.key} />
          {isCurrent ? (
            <View style={styles.eqOverlay}>
              <Equalizer playing={state === 2} size={16} color={colors.white} />
            </View>
          ) : null}
        </View>
      ) : (
        <View style={styles.number}>
          {isCurrent ? (
            <Equalizer playing={state === 2} />
          ) : (
            <Text variant="mono" style={styles.numberText}>
              {track.trackNumber ?? index + 1}
            </Text>
          )}
        </View>
      )}
      <View style={styles.meta}>
        <Text variant="bodyStrong" numberOfLines={1} color={isCurrent ? colors.accentText : colors.text}>
          {track.title}
        </Text>
        <View style={styles.subRow}>
          {downloaded ? <Icon name="arrow-down-circle" size={14} color={colors.accentText} /> : null}
          {track.network ? <Icon name="server-outline" size={14} color={colors.textTertiary} /> : null}
          {track.origin === 'local' && !track.network ? <Icon name="phone-portrait-outline" size={14} color={colors.textTertiary} /> : null}
          <Text variant="caption" numberOfLines={1} style={styles.subText}>
            {unavailable ? `${sub} · Unavailable` : sub}
          </Text>
        </View>
      </View>
      {showDuration ? (
        <Text variant="mono" style={styles.duration}>
          {formatDuration(track.durationMs)}
        </Text>
      ) : null}
    </Pressable>
      {onMore && sel === 0 ? (
        <Pressable accessibilityRole="button" accessibilityLabel="More options" hitSlop={10} onPress={() => onMore(track, index, undefined, select)} style={styles.more}>
          <Icon name="ellipsis-horizontal" size={20} color={colors.textSecondary} />
        </Pressable>
      ) : null}
    </View>
  );
}

export const TrackRow = memo(TrackRowImpl);

const WIDE_ROW_HEIGHT = 56;

/**
 * Wide layout row: a table row with album and duration columns. Mouse: click selects, double-click (or
 * Enter, or the play button that replaces the number / cover on hover) plays, right-click opens the menu.
 * Touch (tablets): tap plays, as on phones.
 */
function WideTrackRow({ track, index, onPress, onMore, leading = 'artwork', subtitle = 'artist' }: TrackRowProps) {
  const styles = useStyles();
  const colors = useColors();
  const state = usePlayer((s) => (s.current?.key === track.key ? (s.isPlaying ? 2 : 1) : 0));
  const isCurrent = state > 0;
  const showAlbum = subtitle === 'artist-album';
  const play = () => onPress(index);
  // The list may be selected from (null: not). 0: not selecting, 1: selecting, 2: this song is selected.
  const scope = useContext(SelectionScopeContext);
  const sel = useRowSelection(scope, track.key);
  const select = scope === null ? undefined : () => startSelection(scope, track.key);

  return (
    <WebPressable
      // A group, not a button: the row holds its own buttons (play, artist, album, like, more), and a screen
      // reader can't reach buttons nested inside one.
      accessibilityRole="group"
      accessibilityLabel={trackRowLabel(track.title, track.artist, state, false)}
      accessibilityHint="Double-click or press Enter to play"
      accessibilityState={sel > 0 ? { selected: sel === 2 } : undefined}
      onPress={(e) => {
        const ne = e.nativeEvent as unknown as { detail?: number; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean };
        if (scope !== null) {
          // Selecting: a click toggles, Shift-click selects a range. Ctrl/Cmd-click (or Shift-click) starts selecting.
          if (sel > 0) {
            if (ne.shiftKey) selectRangeTo(scope, track.key);
            else toggleSelection(scope, track.key);
            return;
          }
          if (ne.ctrlKey || ne.metaKey || ne.shiftKey) {
            startSelection(scope, track.key);
            return;
          }
        }
        // Keyboard activation has no click count; touch plays on a single tap.
        if (ne.detail === undefined || ne.detail >= 2 || !usesFinePointer()) play();
      }}
      onContextMenu={
        onMore
          ? (e) => {
              e.preventDefault();
              onMore(track, index, { x: e.clientX, y: e.clientY }, sel > 0 ? undefined : select);
            }
          : undefined
      }
      style={({ hovered, focused }) => [styles.wideRow, hovered && styles.wideHover, focused && styles.wideSelected, sel === 2 && styles.rowSelected]}>
      {({ hovered, focused }) => {
        const active = !!(hovered || focused);
        return (
          <>
            {sel > 0 ? (
              // Selecting: the lead column is the checkbox, and a click anywhere on the row toggles it.
              <View style={styles.wideLead}>
                <SelectCheck checked={sel === 2} />
              </View>
            ) : (
            <WebPressable accessibilityRole="button" accessibilityLabel={leading !== 'artwork' && !hovered && !isCurrent ? `Play ${track.title}, track ${track.trackNumber ?? index + 1}` : `Play ${track.title}`} onPress={play} style={styles.wideLead}>
              {leading === 'artwork' ? (
                <View>
                  <Artwork uri={track.artworkUri} label={track.album || track.title} size={40} recyclingKey={track.key} />
                  {isCurrent || hovered ? (
                    <View style={styles.eqOverlay}>
                      {hovered ? (
                        <Icon name={state === 2 ? 'pause' : 'play'} size={18} color={colors.white} />
                      ) : (
                        <Equalizer playing={state === 2} size={14} color={colors.white} />
                      )}
                    </View>
                  ) : null}
                </View>
              ) : hovered ? (
                <Icon name={state === 2 ? 'pause' : 'play'} size={16} color={colors.text} />
              ) : isCurrent ? (
                <Equalizer playing={state === 2} />
              ) : (
                <Text variant="mono" style={styles.numberText}>
                  {track.trackNumber ?? index + 1}
                </Text>
              )}
            </WebPressable>
            )}
            <View style={styles.wideTitle}>
              <Text variant="bodyStrong" numberOfLines={1} color={isCurrent ? colors.accentText : colors.text} style={styles.wideTitleText}>
                {track.title}
              </Text>
              <WebPressable onPress={() => nav.artist(track.artistId, track.origin)} style={styles.link}>
                {({ hovered: h }) => (
                  <Text variant="caption" numberOfLines={1} color={h ? colors.text : colors.textSecondary} style={h && styles.underline}>
                    {track.artist}
                  </Text>
                )}
              </WebPressable>
            </View>
            {showAlbum ? (
              <View style={styles.wideAlbum}>
                {track.album ? (
                  <WebPressable onPress={() => nav.album(track.albumId, track.origin)} style={styles.link}>
                    {({ hovered: h }) => (
                      <Text variant="caption" numberOfLines={1} color={h ? colors.text : colors.textSecondary} style={h && styles.underline}>
                        {track.album}
                      </Text>
                    )}
                  </WebPressable>
                ) : null}
              </View>
            ) : null}
            <WideLike track={track} visible={active} />
            <Text variant="mono" style={styles.wideDuration}>
              {formatDuration(track.durationMs)}
            </Text>
            {onMore && sel > 0 ? <View style={styles.wideMore} /> : null}
            {onMore && sel === 0 ? (
              <WebPressable
                accessibilityRole="button"
                accessibilityLabel="More options"
                onPress={(e) => {
                  const ne = e.nativeEvent as unknown as { clientX?: number; clientY?: number };
                  onMore(track, index, ne.clientX !== undefined ? { x: ne.clientX ?? 0, y: ne.clientY ?? 0 } : undefined, select);
                }}
                style={({ hovered: h }) => [styles.wideMore, !active && styles.invisible, h && styles.wideHover]}>
                <Icon name="ellipsis-horizontal" size={18} color={colors.textSecondary} />
              </WebPressable>
            ) : null}
          </>
        );
      }}
    </WebPressable>
  );
}

/** Column titles above a wide-layout track table; renders nothing on phones. */
export function TrackTableHeader({ album }: { album?: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  if (!useIsWide()) return null;
  return (
    <View style={[styles.wideRow, styles.tableHeader]}>
      <Text variant="micro" style={[styles.wideLead, styles.headerText, styles.headerCenter]}>
        #
      </Text>
      <Text variant="micro" style={[styles.wideTitle, styles.headerText]}>
        TITLE
      </Text>
      {album ? (
        <Text variant="micro" style={[styles.wideAlbum, styles.headerText]}>
          ALBUM
        </Text>
      ) : null}
      <View style={styles.wideLike} />
      <View style={styles.wideDuration}>
        <Icon name="time-outline" size={14} color={colors.textTertiary} />
      </View>
      <View style={styles.wideMore} />
    </View>
  );
}

/** Heart that stays visible for liked songs and shows on hover for the rest. */
function WideLike({ track, visible }: { track: AppTrack; visible: boolean }) {
  const styles = useStyles();
  const liked = useIsLiked(track.key);
  return (
    <View style={[styles.wideLike, !visible && !liked && styles.invisible]}>
      <LikeButton track={track} size={16} />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  // minHeight: at a large system font size the two text lines grow the row instead of being clipped.
  row: { minHeight: TRACK_ROW_HEIGHT, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg, gap: space.md },
  main: { flex: 1, minWidth: 0, minHeight: TRACK_ROW_HEIGHT, paddingVertical: space.xs, flexDirection: 'row', alignItems: 'center', gap: space.md, marginLeft: -space.lg, paddingLeft: space.lg },
  pressed: { backgroundColor: colors.pressed },
  rowSelected: { backgroundColor: colors.accentSoft },
  eqOverlay: {
    ...StyleSheet.absoluteFill,
    borderRadius: 8,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  number: { width: 28, alignItems: 'center' },
  numberText: { color: colors.textTertiary, fontSize: 14 },
  meta: { flex: 1, minWidth: 0, gap: 2 },
  subRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  subText: { flexShrink: 1 },
  duration: { color: colors.textTertiary },
  more: { width: 32, height: 40, alignItems: 'center', justifyContent: 'center' },
  wideRow: {
    height: WIDE_ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    marginHorizontal: space.xl,
    paddingHorizontal: space.sm,
    borderRadius: 8,
  },
  wideHover: { backgroundColor: colors.pressed },
  wideSelected: { backgroundColor: colors.surface3 },
  wideLead: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  wideTitle: { flex: 3, minWidth: 0, gap: 1 },
  wideTitleText: { fontSize: 14, lineHeight: 18 },
  wideAlbum: { flex: 2, minWidth: 0 },
  link: { alignSelf: 'flex-start', maxWidth: '100%' },
  underline: { textDecorationLine: 'underline' },
  wideLike: { width: 32, alignItems: 'center' },
  wideDuration: { width: 44, textAlign: 'right', alignItems: 'flex-end', color: colors.textTertiary },
  wideMore: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  invisible: { opacity: 0 },
  tableHeader: {
    height: 36,
    borderRadius: 0,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    marginBottom: space.xs,
  },
  headerText: { color: colors.textTertiary, textAlign: 'left', lineHeight: 36 },
  headerCenter: { textAlign: 'center' },
}));
