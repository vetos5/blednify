import { CastButton } from './player/CastPicker';
import { useStore } from 'zustand';
import { castStore } from '@/core/player/cast';
import { RoomIndicator } from './player/RoomsSheet';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { interpolate, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { onProgress, player, useLite, useMascot, usePlayButton, usePlayer } from '@/core';

import { ChromeDock, ChromeSurface, useChromeLook, useChromeRow, useChromeStyle, usePillGeometry, useQuietOnChrome } from '../chrome';
import { isDocked } from '../chrome-geometry';
import { nowPlayingLabel } from '../now-playing-label';
import { useIsWide } from '../layout';
import { useMiniPan } from '../mini-pan';
import { nav } from '../nav';
import { useIsSelecting } from '../selection';
import { makeStyles, MINI_PLAYER_HEIGHT, radius, space, useColors } from '../theme';
import { Artwork } from './Artwork';
import { BusyRing } from './BusyRing';
import { DockedDeck } from './Deck';
import { IconButton } from './IconButton';
import { Mascot } from './Mascot';
import { useOwnSideInsets } from './PageFrame';
import { Text } from './Text';
import { isTv } from '../tv/tv';

/**
 * Mini player above the tab bar: a docked card, or a pill with the floating navigation styles.
 * Tap or swipe ↑ → Now Playing, swipe ←/→ for next/previous. `style` places it beside the navigation in one row.
 */
export function MiniPlayer({ style }: { style?: StyleProp<ViewStyle> } = {}) {
  const castName = useStore(castStore, (s) => s.name);
  const styles = useStyles();
  const colors = useColors();
  const lite = useLite();
  const mascot = useMascot() && !lite;
  const current = usePlayer((s) => s.current);
  // The selection bar takes the bottom of the screen; the song keeps playing.
  const selecting = useIsSelecting();
  const { mode, label } = usePlayButton();
  const floating = !isDocked(useChromeStyle());
  const geometry = usePillGeometry();
  const row = useChromeRow();
  const pillRadius = geometry.miniRadius;
  // Apple's Liquid Glass look (iPhone/iPad web): a slimmer capsule that dips like a pressed glass button.
  const liquid = useChromeLook() === 'liquid';
  const quiet = useQuietOnChrome();
  const [down, setDown] = useState(false);
  const { pan, x, y } = useMiniPan();
  /** The jolt (dp, vertical) when tiny Bled lands hard on her backside. */
  const bump = useSharedValue(0);

  const contentStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() * 0.6 }],
    opacity: interpolate(Math.abs(x.get()), [0, 160], [1, 0.4], 'clamp'),
  }));
  const liftStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: Math.max(y.get() * 0.4, -24) + bump.get() }],
  }));

  // The TV's rail shows the song.
  if (!current || selecting || isTv) return null;

  const card = (
      <GestureDetector gesture={pan}>
        {/* The play and next buttons are siblings of the main button, not nested in it: a screen reader on web
            can't reach a button inside a button. */}
        <View style={floating ? [styles.pill, { borderRadius: pillRadius, height: geometry.miniHeight }] : [styles.card, row && styles.cardRow]}>
          {/* The ledge tiny Bled sits on: a lit top edge, so her legs read as hanging over it. */}
          {mascot ? (
            <LinearGradient
              pointerEvents="none"
              colors={['transparent', colors.text, 'transparent']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={[styles.ledge, { marginHorizontal: floating ? pillRadius / 2 : 0 }]}
            />
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={nowPlayingLabel(current.title, current.artist, Platform.OS === 'web')}
            onPress={nav.player}
            onPressIn={liquid ? () => setDown(true) : undefined}
            onPressOut={liquid ? () => setDown(false) : undefined}
            style={styles.main}>
            <Animated.View style={[styles.content, contentStyle]}>
              <Artwork uri={current.artworkUri} label={current.album || current.title} size={liquid ? 40 : 44} round={floating} recyclingKey={current.key} priority="high" />
              <View style={styles.meta}>
                {/* The bar has a fixed height (screens pad for it), so its two lines stop growing at 1.3x; the full
                    player shows the title at any size. */}
                <Text variant="bodyStrong" numberOfLines={1} maxFontSizeMultiplier={MINI_FONT_MAX}>
                  {current.title}
                </Text>
                <Text variant="caption" color={quiet} numberOfLines={1} maxFontSizeMultiplier={MINI_FONT_MAX}>
                  {castName ? `Playing on ${castName}` : current.artist}
                </Text>
              </View>
            </Animated.View>
          </Pressable>
          {castName ? <CastButton /> : null}
          <RoomIndicator />
          {/* Busy (loading, or retrying for as long as an outage lasts) is the same Pause with a ring around it, so
              the only way to stop it stays visible and the glyph doesn't jump. */}
          <View>
            <IconButton icon={mode === 'play' ? 'play' : 'pause'} label={label} busy={mode === 'busy'} size={26} haptic onPress={player.togglePlay} />
            {mode === 'busy' && <BusyRing size={40} stroke={2.5} color={colors.textSecondary} />}
          </View>
          <IconButton icon="play-skip-forward" label="Next song" size={22} haptic onPress={player.next} />
          <MiniProgress inset={floating ? pillRadius : space.sm} />
        </View>
      </GestureDetector>
  );
  return (
    <Animated.View style={[floating ? null : styles.wrap, style, liftStyle]}>
      {floating ? (
        liquid ? (
          <View style={[styles.pressable, down && styles.pressed]}>
            <ChromeSurface radius={pillRadius}>{card}</ChromeSurface>
          </View>
        ) : (
          <ChromeSurface radius={pillRadius}>{card}</ChromeSurface>
        )
      ) : (
        card
      )}
      <Mascot playing={mode !== 'play'} bump={bump} />
    </Animated.View>
  );
}

/** MiniPlayer for full-screen stack routes (album / artist / playlist) that sit above the tab bar. */
export function DockedMiniPlayer() {
  const styles = useStyles();
  const hasTrack = usePlayer((s) => s.current !== null);
  const selecting = useIsSelecting();
  const insets = useSafeAreaInsets();
  const sides = useOwnSideInsets();
  const chrome = useChromeStyle();
  // The wide layout has a player bar under every page.
  const wide = useIsWide();
  if (!hasTrack || wide || selecting || isTv) return null;
  if (chrome === 'deck') return <DockedDeck />;
  if (chrome !== 'classic') {
    return (
      <ChromeDock>
        <MiniPlayer />
      </ChromeDock>
    );
  }
  return (
    <View style={[styles.docked, { paddingBottom: insets.bottom, paddingLeft: sides.left, paddingRight: sides.right }]}>
      <MiniPlayer />
    </View>
  );
}

/** Follows progress through a store subscription, so ticks never re-render React. */
function MiniProgress({ inset }: { inset: number }) {
  const styles = useStyles();
  const p = useSharedValue(0);
  useEffect(
    () =>
      onProgress(({ positionMs, durationMs }) => {
        const ratio = durationMs > 0 ? Math.min(1, positionMs / durationMs) : 0;
        // One step per 4 Hz tick, a fraction of a pixel on most songs. Easing between ticks never ended, so the screen was
        // redrawn on every frame for as long as a song played.
        p.set(ratio);
      }),
    [p],
  );
  const style = useAnimatedStyle(() => ({ transform: [{ scaleX: p.get() }] }));
  return (
    <View style={[styles.track, { left: inset, right: inset }]} pointerEvents="none">
      <Animated.View style={[styles.fill, style]} />
    </View>
  );
}

/** Largest font scale the bar's title and artist follow (see the bar). */
const MINI_FONT_MAX = 1.3;

const useStyles = makeStyles((colors) => ({
  wrap: { paddingHorizontal: space.sm, paddingBottom: space.xs },
  docked: { paddingTop: space.xs, backgroundColor: colors.bg },
  ledge: { position: 'absolute', left: 0, right: 0, top: 0, height: 1, opacity: 0.55, zIndex: 1 },
  card: {
    height: MINI_PLAYER_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: space.sm,
    paddingRight: space.xs,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    overflow: 'hidden',
  },
  cardRow: { height: MINI_PLAYER_HEIGHT - space.sm },
  pill: {
    height: MINI_PLAYER_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: space.sm,
    paddingRight: space.sm,
    overflow: 'hidden',
  },
  // Apple's press: the capsule dips and springs back (web only, so CSS does the spring).
  pressable: { transitionProperty: 'transform', transitionDuration: '380ms', transitionTimingFunction: 'cubic-bezier(0.34, 1.56, 0.64, 1)' } as ViewStyle,
  pressed: { transform: [{ scale: 0.97 }] },
  main: { flex: 1, minWidth: 0, alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center' },
  content: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, minWidth: 0 },
  meta: { flex: 1, minWidth: 0 },
  track: {
    position: 'absolute',
    bottom: 0,
    height: 2,
    borderRadius: 1,
    backgroundColor: colors.track,
    overflow: 'hidden',
  },
  fill: { height: '100%', width: '100%', backgroundColor: colors.accent, transformOrigin: 'left' },
}));
