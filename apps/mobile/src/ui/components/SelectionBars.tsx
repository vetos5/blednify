import { useEffect } from 'react';
import { BackHandler, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeInUp, FadeOutDown, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore } from 'zustand';

import { fileStorageSupported, libIndex, useSettings, type AppTrack } from '@/core';

import { ChromeDock, ChromeSurface, useChromeLook, useChromeStyle, usePillGeometry } from '../chrome';
import { isDocked, selectionBarBox, WIDE_SELECTION_BAR_HEIGHT } from '../chrome-geometry';
import { plural } from '../format';
import { haptics } from '../haptics';
import { HEADER_ROW_HEIGHT, useGutter, useIsWide } from '../layout';
import { useRootTop } from '../nav';
import { showSheet } from '../overlay';
import {
  confirmDeleteLocalSelection,
  confirmDeleteServerSelection,
  downloadSelection,
  likeSelection,
  playSelectionNext,
  queueSelection,
  removeDownloadsOfSelection,
  removeSelectionFromPlaylist,
  uploadSelection,
} from '../selection-actions';
import { planBatch } from '../selection-pure';
import { currentSelection, exitSelection, toggleSelectAll, useAllSelected, useIsSelecting, useSelectionCount } from '../selection';
import { makeStyles, radius, space, useColors, type Palette } from '../theme';
import { SheetAction, SheetHeader } from './ActionSheet';
import { Icon, type IconName } from './Icon';
import { IconButton } from './IconButton';
import { PlaylistPicker } from './PlaylistPicker';
import { useTabPosition } from '../tab-position';
import { Text } from './Text';

/**
 * The chrome of selecting several songs (see selection.ts): a bar over the screen's header with the count, and an action
 * bar where the navigation (and the mini player) were. Mounted once over the page: the phone layout's root (as the
 * overlay of its `ChromeHost`, so Glass and Expressive have the page to blur), and the wide layout's page column.
 *
 * The bars take the navigation style's shape and material: the action bar is the navigation pill's size, place and
 * glass (or the classic tab bar's strip); the top bar is a solid header, or frosted glass over the page with Glass and
 * Expressive.
 */
export function SelectionBars() {
  const styles = useStyles();
  const active = useIsSelecting();
  useEffect(() => {
    if (!active || Platform.OS === 'web') return;
    // The hardware back button ends the selection rather than leaving the screen. A sheet opened over the bar adds its
    // own listener later, which runs first.
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      exitSelection();
      return true;
    });
    return () => sub.remove();
  }, [active]);
  return (
    <View pointerEvents="box-none" style={styles.fill}>
      {active ? <TopBar /> : null}
      {active ? <ActionBar /> : null}
    </View>
  );
}

function TopBar() {
  const styles = useStyles();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const wide = useIsWide();
  const gutter = useGutter();
  const count = useSelectionCount();
  const all = useAllSelected();
  const box = wide ? { height: WIDE_TOP_HEIGHT, paddingHorizontal: gutter - space.sm } : { paddingTop: insets.top, height: insets.top + HEADER_ROW_HEIGHT + space.xs };
  return (
    <Animated.View entering={FadeInUp.duration(160)} exiting={FadeOutUp.duration(120)} style={styles.top}>
      {/* The header's surface in Classic and Floating; frosted glass over the page in Glass and Expressive. */}
      <ChromeSurface bar radius={0} style={[styles.topRow, box]}>
        <IconButton icon="close" label="Cancel selection" onPress={() => exitSelection()} />
        <Text variant="subheading" numberOfLines={1} style={styles.title} accessibilityLiveRegion="polite">
          {count} selected
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={all ? 'Deselect all' : 'Select all'}
          hitSlop={8}
          onPress={() => {
            haptics.select();
            toggleSelectAll();
          }}
          style={styles.selectAll}>
          <Text variant="bodyStrong" color={colors.accentText}>
            {all ? 'Deselect all' : 'Select all'}
          </Text>
        </Pressable>
      </ChromeSurface>
    </Animated.View>
  );
}

const WIDE_TOP_HEIGHT = 64;

function ActionBar() {
  const styles = useStyles();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const wide = useIsWide();
  const chrome = useChromeStyle();
  const g = usePillGeometry();
  const none = useSelectionCount() === 0;
  // The Library's section track sits just above the navigation; the dock's band joins its own (see ChromeDock).
  const onTabs = useRootTop() === '(tabs)';
  const libraryFocused = useTabPosition('library').focused;
  const railAbove = onTabs && libraryFocused;
  const look: BarLook = wide ? 'card' : isDocked(chrome) ? 'strip' : 'pill';

  const buttons = (
    <>
      <BarButton look={look} icon="add-circle-outline" label="Add to playlist" short="Playlist" disabled={none} onPress={addToPlaylist} />
      <BarButton look={look} icon="play-forward-outline" label="Play next" short="Play next" disabled={none} onPress={() => playSelectionNext(currentSelection()?.tracks ?? [])} />
      <BarButton look={look} icon="list-outline" label="Add to queue" short="Queue" disabled={none} onPress={() => queueSelection(currentSelection()?.tracks ?? [])} />
      <BarButton look={look} icon="ellipsis-horizontal" label="More actions" short="More" disabled={none} onPress={openMore} />
    </>
  );

  if (wide) {
    return (
      <View pointerEvents="box-none" style={styles.wideDock}>
        <Animated.View entering={FadeInDown.duration(160)} exiting={FadeOutDown.duration(120)} style={[styles.card, styles.wideCard]}>
          {buttons}
        </Animated.View>
      </View>
    );
  }
  if (isDocked(chrome)) {
    // Where the tab bar was, covering it: the same height, background and top edge.
    return (
      <Animated.View
        entering={FadeInDown.duration(160)}
        exiting={FadeOutDown.duration(120)}
        style={[styles.strip, { height: selectionBarBox(chrome, insets.bottom).height + insets.bottom, paddingBottom: insets.bottom, backgroundColor: colors.bg }]}>
        {buttons}
      </Animated.View>
    );
  }
  // The floating styles: the navigation pill's spot, size and material (opaque, or glass blurring the page), on the same dock.
  return (
    <ChromeDock pills={[{ height: g.navHeight, radius: g.navHeight / 2 }]} railAbove={railAbove}>
      <Animated.View entering={FadeInDown.duration(160)} exiting={FadeOutDown.duration(120)}>
        <ChromeSurface radius={g.navHeight / 2} style={{ height: g.navHeight }}>
          <View style={[styles.pillRow, { gap: g.tabGap, paddingHorizontal: g.navPad }]}>{buttons}</View>
        </ChromeSurface>
      </Animated.View>
    </ChromeDock>
  );
}

function addToPlaylist() {
  const sel = currentSelection();
  if (!sel?.tracks.length) return;
  showSheet(<PlaylistPicker tracks={sel.tracks} onAdded={() => exitSelection()} />);
}

function openMore() {
  const sel = currentSelection();
  if (!sel?.tracks.length) return;
  showSheet(<SelectionMore tracks={sel.tracks} inPlaylist={!!sel.list.playlistId} />);
}

/** `strip`: the classic tab bar's tabs, `pill`: the floating navigation's tabs, `card`: the wide layout's card. */
type BarLook = 'strip' | 'pill' | 'card';

function BarButton({ look, icon, label, short, disabled, onPress }: { look: BarLook; icon: IconName; label: string; short: string; disabled: boolean; onPress: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  const g = usePillGeometry();
  const pill = look === 'pill';
  const liquid = useChromeLook() === 'liquid';
  // The navigation's own sizes: its icon, and (Expressive) its label type; the indicator's height and round ends.
  const indicator = g.navHeight - g.navPad * 2;
  const labelStyle = pill && g.label ? g.label : look === 'strip' ? styles.stripLabel : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      android_ripple={pill ? undefined : { color: colors.ripple, borderless: false }}
      onPress={() => {
        haptics.select();
        onPress();
      }}
      style={({ pressed }) => [
        styles.button,
        pill && { height: indicator, borderRadius: indicator / 2 },
        disabled && styles.disabled,
        // The pill's buttons light up like the navigation's active indicator.
        pressed && (pill ? styles.pressedTrack : styles.pressed),
      ]}>
      <Icon name={icon} size={look === 'card' ? 22 : pill ? g.tabIcon : 24} color={colors.text} strokeWidth={2} />
      <Text variant={pill && g.label ? 'bodyStrong' : 'micro'} color={liquid ? colors.text : colors.textSecondary} style={labelStyle} numberOfLines={1} maxFontSizeMultiplier={1.2}>
        {short}
      </Text>
      {/* The classic tab bar's dot slot under each tab, so icon and label sit at the same height. */}
      {look === 'strip' ? <View style={styles.dotSlot} /> : null}
    </Pressable>
  );
}

/** The "More" sheet: the actions that apply to at least one selected song, each to the songs it applies to. */
function SelectionMore({ tracks, inPlaylist }: { tracks: readonly AppTrack[]; inPlaylist: boolean }) {
  const colors = useColors();
  const liked = useStore(libIndex, (s) => s.liked);
  const downloads = useStore(libIndex, (s) => s.downloads);
  const { adminMode, adminToken } = useSettings();
  const plan = planBatch(tracks, {
    liked: (k) => liked.has(k),
    downloaded: (k) => downloads.has(k),
    fileStorage: fileStorageSupported,
    admin: adminMode && !!adminToken,
  });
  // Said when an action reaches only some of the selected songs.
  const some = (list: readonly AppTrack[]) =>
    list.length === tracks.length ? undefined : (
      <Text variant="mono" color={colors.textTertiary}>
        {list.length}
      </Text>
    );
  return (
    <View>
      <SheetHeader title={`${plural(tracks.length, 'song')} selected`} />
      {plan.like ? (
        <SheetAction
          icon={plan.like === 'unlike' ? 'heart' : 'heart-outline'}
          iconColor={plan.like === 'unlike' ? colors.accentText : undefined}
          label={plan.like === 'unlike' ? 'Remove from Liked' : 'Like'}
          trailing={plan.like === 'like' ? some(plan.likeTargets) : undefined}
          onPress={() => void likeSelection(plan.likeTargets, plan.like === 'like')}
        />
      ) : null}
      {plan.download.length ? (
        <SheetAction icon="arrow-down-circle-outline" label="Download" trailing={some(plan.download)} onPress={() => downloadSelection(plan.download)} />
      ) : null}
      {plan.removeDownload.length ? (
        <SheetAction icon="trash-outline" label="Remove downloads" trailing={some(plan.removeDownload)} onPress={() => void removeDownloadsOfSelection(plan.removeDownload)} />
      ) : null}
      {inPlaylist ? <SheetAction icon="remove-circle-outline" label="Remove from this playlist" onPress={() => void removeSelectionFromPlaylist()} /> : null}
      {plan.upload.length ? (
        <SheetAction icon="cloud-upload-outline" label="Upload to server" trailing={some(plan.upload)} onPress={() => uploadSelection(plan.upload)} />
      ) : null}
      {plan.deleteServer.length ? (
        <SheetAction
          icon="trash-outline"
          label="Delete from server"
          destructive
          trailing={some(plan.deleteServer)}
          onPress={() => confirmDeleteServerSelection(plan.deleteServer)}
        />
      ) : null}
      {plan.deleteLocal.length ? (
        <SheetAction
          icon="trash-outline"
          label="Delete from device"
          destructive
          trailing={some(plan.deleteLocal)}
          onPress={() => confirmDeleteLocalSelection(plan.deleteLocal)}
        />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors: Palette) => ({
  fill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  // The bar's own box; the material (solid, or glass) is the ChromeSurface in it. A background nobody can see: gesture
  // handler lets touches through a view without one, and nothing under the bar may be tapped.
  top: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: 'rgba(0,0,0,0.004)' },
  topRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.sm, gap: space.xs },
  title: { flex: 1 },
  selectAll: { minHeight: 44, paddingHorizontal: space.md, justifyContent: 'center' },
  card: {
    flexDirection: 'row',
    alignItems: 'stretch',
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    boxShadow: colors.isLight ? '0 6px 20px rgba(0,0,0,0.14)' : '0 8px 24px rgba(0,0,0,0.45)',
    overflow: 'hidden',
  },
  // The classic tab bar's box: its top space (`space.xs`) and hairline top edge.
  strip: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'stretch',
    paddingTop: space.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  pillRow: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  wideDock: { position: 'absolute', left: 0, right: 0, bottom: space.lg, alignItems: 'center' },
  wideCard: { width: '100%', maxWidth: 520, height: WIDE_SELECTION_BAR_HEIGHT, borderRadius: radius.lg },
  button: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2 },
  pressed: { backgroundColor: colors.pressed },
  pressedTrack: { backgroundColor: colors.track },
  stripLabel: { letterSpacing: 0.2, fontWeight: '600' },
  dotSlot: { width: 4, height: 4, marginTop: 2 },
  disabled: { opacity: 0.35 },
}));
