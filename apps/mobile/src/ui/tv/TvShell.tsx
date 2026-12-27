/**
 * The TV frame: a navigation rail on the left in place of the bottom tabs and the mini player, and every screen
 * inside the picture's safe margin (the app's own screens read it as their safe-area insets).
 */
import { usePathname } from 'expo-router';
import { useEffect, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { useStore } from 'zustand';

import { player, usePlayer } from '@/core';
import { progressStore } from '@/core/player/store';

import { Artwork } from '../components/Artwork';
import { Icon, type IconName } from '../components/Icon';
import { Text } from '../components/Text';
import { nav, useRootTop } from '../nav';
import { tabsStore } from '../tab-position';
import { makeStyles, radius, space, useColors } from '../theme';
import { TV_FIRST, TvFocusScope } from './FocusScope';
import { setupTv, useTvKeys } from './tv';
import { hasRail, OVERSCAN, TV_RAIL_WIDTH, tvInsets } from './tv-pure';

/** How far one press of the remote's wind keys goes (held, they repeat). */
const WIND_MS = 10_000;

/** Root overlays (sheets, toasts, selection bars) keep the margin on all sides. */
const OVERLAY_INSETS = tvInsets('player');

export function TvShell({ children, overlays }: { children: ReactNode; overlays: ReactNode }) {
  const styles = useStyles();
  const accent = useColors().accent;
  useEffect(() => setupTv(accent), [accent]);
  useTvKeys((key) => {
    if (key !== 'forward' && key !== 'rewind') return;
    player.seekTo(Math.max(0, progressStore.getState().positionMs + (key === 'forward' ? WIND_MS : -WIND_MS)));
  });
  const top = useRootTop();
  return (
    <SafeAreaInsetsContext.Provider value={OVERLAY_INSETS}>
      <View style={styles.row}>
        {hasRail(top) ? <Rail top={top} /> : null}
        <View style={styles.page}>{children}</View>
      </View>
      {overlays}
    </SafeAreaInsetsContext.Provider>
  );
}

/** The safe margin as one screen sees it. */
export function TvScreenInsets({ route, children }: { route: string; children: ReactNode }) {
  return <SafeAreaInsetsContext.Provider value={tvInsets(route)}>{children}</SafeAreaInsetsContext.Provider>;
}

type Item = { key: string; label: string; icon: IconName; iconActive: IconName; onPress: () => void };

const ITEMS: Item[] = [
  { key: 'index', label: 'Home', icon: 'home-outline', iconActive: 'home', onPress: () => nav.tab('index') },
  { key: 'search', label: 'Search', icon: 'search-outline', iconActive: 'search', onPress: () => nav.tab('search') },
  { key: 'library', label: 'Library', icon: 'albums-outline', iconActive: 'albums', onPress: () => nav.library() },
  { key: 'settings', label: 'Settings', icon: 'settings-outline', iconActive: 'settings-outline', onPress: nav.settings },
];

const SETTINGS_PATH = /^\/(settings|appearance)(\/|$)/;

function Rail({ top }: { top: string }) {
  const styles = useStyles();
  const colors = useColors();
  const current = usePlayer((s) => s.current);
  const pathname = usePathname();
  const tab = useStore(tabsStore, (s) => s.names[s.index]) ?? 'index';
  const selected = SETTINGS_PATH.test(pathname) ? 'settings' : top === 'queue' ? 'playing' : tab;
  return (
    <View style={styles.rail}>
      <TvFocusScope autoFocus={false} enterPreferred>
        <View style={styles.items} accessibilityRole="tablist">
          {ITEMS.map((item) => {
            const on = item.key === selected;
            return (
              <Pressable
                key={item.key}
                nativeID={on ? TV_FIRST : undefined}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                accessibilityLabel={item.label}
                style={[styles.item, on && styles.itemOn]}
                onPress={item.onPress}>
                <Icon name={on ? item.iconActive : item.icon} size={28} color={on ? colors.text : colors.textSecondary} />
                <Text variant="micro" color={on ? colors.text : colors.textSecondary}>
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
          {current ? (
            <Pressable
              nativeID={selected === 'playing' ? TV_FIRST : undefined}
              accessibilityRole="button"
              accessibilityLabel={`Now playing: ${current.title} by ${current.artist}`}
              style={[styles.item, selected === 'playing' && styles.itemOn]}
              onPress={nav.player}>
              <Artwork uri={current.artworkUri} label={current.album || current.title} size={36} radius={radius.sm} recyclingKey={current.key} />
              <Text variant="micro">Playing</Text>
            </Pressable>
          ) : null}
        </View>
      </TvFocusScope>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  row: { flex: 1, flexDirection: 'row' },
  page: { flex: 1, minWidth: 0 },
  rail: {
    width: TV_RAIL_WIDTH,
    paddingLeft: OVERSCAN.x,
    paddingRight: space.sm,
    paddingVertical: OVERSCAN.y,
    backgroundColor: colors.bg,
  },
  items: { flex: 1, justifyContent: 'center', gap: space.sm },
  item: { height: 68, alignItems: 'center', justifyContent: 'center', gap: space.xs, borderRadius: radius.md },
  itemOn: { backgroundColor: colors.surface2 },
}));
