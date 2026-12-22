import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, View, type ViewStyle } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { Easing, interpolate, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { onProgress, player, useMascot, usePlayButton, usePlayer } from '@/core';

import { ChromeDock, ChromeSurface, useChromeLook, useChromeStyle, usePillGeometry } from '../chrome';
import { nowPlayingLabel } from '../now-playing-label';
import { haptics } from '../haptics';
import { useIsWide } from '../layout';
import { nav } from '../nav';
import { useIsSelecting } from '../selection';
import { makeStyles, MINI_PLAYER_HEIGHT, radius, space, useColors } from '../theme';
import { Artwork } from './Artwork';
import { BusyRing } from './BusyRing';
import { IconButton } from './IconButton';
import { Mascot } from './Mascot';
import { Text } from './Text';

const SWIPE_THRESHOLD = 72;
const OPEN_THRESHOLD = 36;

function skip(dir: 1 | -1) {
  haptics.tap();
  if (dir > 0) player.next();
  else player.previous();
}

/**
 * Mini player above the tab bar: a docked card, or a pill with the floating navigation styles.
 * Tap or swipe ↑ → Now Playing, swipe ←/→ for next/previous.
 */
export function MiniPlayer() {
  const styles = useStyles();
  const colors = useColors();
  const mascot = useMascot();
  const current = usePlayer((s) => s.current);
  // The selection bar takes the bottom of the screen; the song keeps playing.
  const selecting = useIsSelecting();
  const { mode, label } = usePlayButton();
  const floating = useChromeStyle() !== 'classic';
  const geometry = usePillGeometry();
  const pillRadius = geometry.miniRadius;
  // Apple's Liquid Glass look (iPhone/iPad web): a slimmer capsule that dips like a pressed glass button.
  const liquid = useChromeLook() === 'liquid';
  const [down, setDown] = useState(false);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  /** Axis the drag locked to on activation: 0 horizontal (skip), 1 vertical (open player). */
  const axis = useSharedValue(0);
  /** The jolt (dp, vertical) when tiny Bled lands hard on her backside. */
  const bump = useSharedValue(0);

  const pan = usePanGesture({
    activeOffsetX: [-14, 14],
    activeOffsetY: -14,
    onActivate: (e) => {
      'worklet';
      axis.set(Math.abs(e.translationY) > Math.abs(e.translationX) ? 1 : 0);
    },
    onUpdate: (e) => {
      'worklet';
      if (axis.get() === 1) y.set(Math.min(0, e.translationY));
      else x.set(e.translationX);
    },
    onDeactivate: (e) => {
      'worklet';
      if (axis.get() === 1) {
        if (e.translationY < -OPEN_THRESHOLD || e.velocityY < -600) scheduleOnRN(nav.player);
      } else {
        const fling = Math.abs(e.velocityX) > 700;
        if (Math.abs(e.translationX) > SWIPE_THRESHOLD || fling) {
          scheduleOnRN(skip, e.translationX < 0 ? 1 : -1);
        }
      }
      x.set(withSpring(0, { damping: 20, stiffness: 240 }));
      y.set(withSpring(0, { damping: 20, stiffness: 240 }));
    },
  });

  const contentStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() * 0.6 }],
    opacity: interpolate(Math.abs(x.get()), [0, 160], [1, 0.4], 'clamp'),
  }));
  const liftStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: Math.max(y.get() * 0.4, -24) + bump.get() }],
  }));

  if (!current || selecting) return null;

  const card = (
      <GestureDetector gesture={pan}>
        {/* The play and next buttons are siblings of the main button, not nested in it: a screen reader on web
            can't reach a button inside a button. */}
        <View style={floating ? [styles.pill, { borderRadius: pillRadius, height: geometry.miniHeight }] : styles.card}>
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
                <Text variant="caption" numberOfLines={1} maxFontSizeMultiplier={MINI_FONT_MAX}>
                  {current.artist}
                </Text>
              </View>
            </Animated.View>
          </Pressable>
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
    <Animated.View style={[floating ? null : styles.wrap, liftStyle]}>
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
  const chrome = useChromeStyle();
  // The wide layout has a player bar under every page.
  const wide = useIsWide();
  if (!hasTrack || wide || selecting) return null;
  if (chrome !== 'classic') {
    return (
      <ChromeDock>
        <MiniPlayer />
      </ChromeDock>
    );
  }
  return (
    <View style={[styles.docked, { paddingBottom: insets.bottom }]}>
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
        // Native eases between ticks; web avoids a JS animation running throughout playback.
        p.set(Platform.OS === 'web' || Math.abs(p.get() - ratio) > 0.05 ? ratio : withTiming(ratio, { duration: 260, easing: Easing.linear }));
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
