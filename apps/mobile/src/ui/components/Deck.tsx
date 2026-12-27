import { useStore } from 'zustand';
import { castStore } from '@/core/player/cast';
import { CastButton } from './player/CastPicker';
import { RoomIndicator } from './player/RoomsSheet';
import type { MaterialTopTabBarProps } from 'expo-router/js-top-tabs';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Animated as RNAnimated, Platform, Pressable, View, type ViewStyle } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { interpolate, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';

import { player, useMascot, usePlayButton, usePlayer, type AppTrack, type RepeatMode } from '@/core';

import { DECK_ROW_HEIGHT, DECK_TABS_HEIGHT, DECK_TITLE_HEIGHT, ROW_NAV_WIDTH } from '../chrome-geometry';
import { deckPalette } from '../deck-palette';
import { haptics } from '../haptics';
import { lcdTitleOf } from '../lcd-title';
import { useMiniPan } from '../mini-pan';
import { nav } from '../nav';
import { useScreenShape } from '../layout';
import { nowPlayingLabel } from '../now-playing-label';
import { useIsSelecting } from '../selection';
import { shouldJumpToTab } from '../tab-focus';
import { TABS } from '../tabs';
import { usePublishTabs, type TabPosition } from '../tab-position';
import { gradientFill, makeStyles, useColors } from '../theme';
import { BusyRing } from './BusyRing';
import { LcdPanel, LcdReadout, LcdTitle } from './deck/Lcd';
import { KnobButton, Led, MetalTitleBar, PillButton, SeekGroove, useMetalPill } from './deck/parts';
import { Icon } from './Icon';
import { Mascot } from './Mascot';
import { useOwnSideInsets } from './PageFrame';
import { Text } from './Text';

/**
 * The Deck navigation style: the bottom of the screen as a hardware player of the early 2000s. A title bar, an LCD with
 * the clock and the song, a seek groove, chrome transport buttons with green shuffle and repeat lamps, and the tabs as
 * metal buttons, the open one lit like the LCD. Docked in the layout flow like Classic, so nothing is blurred and no
 * page draws under it; while a song plays it redraws once per playback tick (about 4 a second), never in between.
 */
export function DeckTabBar({ state, position, jumpTo, emitter, navigateToTab, insets }: MaterialTopTabBarProps) {
  usePublishTabs({ state, position, jumpTo });
  const styles = useStyles();
  const shows = useShownTrack();
  const row = useScreenShape().row;
  // One tick per tab change, whether it came from a tap or a swipe of the pager.
  const lastIndex = useRef(state.index);
  useEffect(() => {
    if (state.index !== lastIndex.current) haptics.select();
    lastIndex.current = state.index;
  }, [state.index]);
  return (
    <DeckShell track={shows} bottom={insets.bottom}>
      <View role="navigation" style={[styles.tabs, row && styles.tabsRow, row && (shows ? styles.tabsBeside : styles.tabsAlone)]} accessibilityRole="tablist">
        {state.routes.map((route, i) => {
          const tab = TABS[route.name];
          if (!tab) return null;
          const focused = i === state.index;
          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={tab.label}
              hitSlop={{ top: 6, bottom: 8, left: 4, right: 4 }}
              style={styles.tab}
              onPress={() => {
                const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (shouldJumpToTab(state.index, i) && !event.defaultPrevented) navigateToTab(route.key);
              }}
              onLongPress={() => emitter.emit({ type: 'tabLongPress', target: route.key })}>
              <TabFace tab={tab} index={i} focused={focused} position={position} />
            </Pressable>
          );
        })}
      </View>
    </DeckShell>
  );
}

/** The Deck without its tabs, for full-screen stack routes (album, artist, playlist). */
export function DockedDeck() {
  const shows = useShownTrack();
  const insets = useSafeAreaInsets();
  return shows ? <DeckShell track={shows} bottom={insets.bottom} /> : null;
}

/** The selection bar takes the bottom of the screen; the song keeps playing. */
function useShownTrack(): AppTrack | null {
  const current = usePlayer((s) => s.current);
  return useIsSelecting() ? null : current;
}

function DeckShell({ track, bottom, children }: { track: AppTrack | null; bottom: number; children?: ReactNode }) {
  const styles = useStyles();
  const mascot = useMascot();
  const { mode } = usePlayButton();
  /** The jolt (dp, vertical) when tiny Bled lands hard on her backside. */
  const bump = useSharedValue(0);
  const jolt = useAnimatedStyle(() => ({ transform: [{ translateY: bump.get() }] }));
  const row = useScreenShape().row;
  const sides = useOwnSideInsets();
  return (
    <Animated.View style={jolt}>
      <View style={row && [styles.shellRow, { paddingLeft: sides.left, paddingRight: sides.right }]}>
        {row ? null : <MetalTitleBar title="Blednify" height={DECK_TITLE_HEIGHT} round="top" />}
        {row ? (
          // One row, the mini deck first in the tree and drawn on the right of the tabs.
          <View style={styles.rowBody}>
            {track ? <DeckMini track={track} /> : null}
            {children}
          </View>
        ) : (
          <>
            {track ? <DeckPlayer track={track} /> : null}
            {children}
          </>
        )}
        <View style={[styles.foot, { height: bottom }]} />
      </View>
      {track && mascot ? <Mascot playing={mode !== 'play'} bump={bump} /> : null}
    </Animated.View>
  );
}

export const REPEAT_LABEL: Record<RepeatMode, string> = { off: 'Repeat off', all: 'Repeat all', one: 'Repeat one' };

/** The LCD (tap or swipe up for Now Playing, sideways to skip), the seek groove and the transport. */
function DeckPlayer({ track }: { track: AppTrack }) {
  const styles = useStyles();
  const d = deckPalette(useColors());
  const { mode, label } = usePlayButton();
  const shuffle = usePlayer((s) => s.shuffle);
  const repeat = usePlayer((s) => s.repeat);
  const casting = useStore(castStore, (s) => !!s.name);
  const { pan, x, y } = useMiniPan();
  const dragged = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() * 0.6 }, { translateY: Math.max(y.get() * 0.2, -8) }],
    opacity: interpolate(Math.abs(x.get()), [0, 160], [1, 0.4], 'clamp'),
  }));
  return (
    <View style={styles.player}>
      <GestureDetector gesture={pan}>
        <View>
          <Pressable accessibilityRole="button" accessibilityLabel={nowPlayingLabel(track.title, track.artist, Platform.OS === 'web')} onPress={nav.player}>
            <LcdPanel style={casting ? styles.castLcd : styles.lcd}>
              <View style={styles.clip}>
                <Animated.View style={[styles.fill, dragged]}>
                  <LcdReadout track={track} playing={mode !== 'play'} height={19} bars={18} />
                  <View style={styles.lcdTitle}>
                    <LcdTitle text={lcdTitleOf(track)} size={16} />
                  </View>
                </Animated.View>
              </View>
            </LcdPanel>
          </Pressable>
        </View>
      </GestureDetector>
      {casting ? <View style={styles.cast}><CastButton /></View> : null}
      <RoomIndicator />
      <View style={styles.seek}>
        <SeekGroove key={track.key} fallbackDurationMs={track.durationMs} slop={4} />
      </View>
      <View style={styles.transport}>
        <View style={styles.well}>
          <Well from={d.m4} to={d.m3} />
          <KnobButton icon="play-skip-back" label="Previous song" size={29} iconSize={14} onPress={player.previous} />
          {/* Busy (loading, or retrying for as long as an outage lasts) is the same Pause with a ring around it. */}
          <KnobButton icon={mode === 'play' ? 'play' : 'pause'} label={label} busy={mode === 'busy'} size={32} iconSize={16} lit onPress={player.togglePlay}>
            {mode === 'busy' ? <BusyRing size={30} stroke={2.5} color={d.glyph} /> : null}
          </KnobButton>
          <KnobButton icon="play-skip-forward" label="Next song" size={29} iconSize={14} onPress={player.next} />
        </View>
        <View style={styles.modes}>
          <KnobButton icon="shuffle" label={shuffle ? 'Shuffle on' : 'Shuffle off'} size={26} iconSize={13} onPress={player.toggleShuffle} />
          <Led on={shuffle} />
          <KnobButton icon="repeat" label={REPEAT_LABEL[repeat]} size={26} iconSize={13} onPress={player.cycleRepeat}>
            {repeat === 'one' ? <RepeatOne /> : null}
          </KnobButton>
          <Led on={repeat !== 'off'} />
          <PillButton icon="list" label="Queue" height={28} onPress={nav.queue} />
        </View>
      </View>
    </View>
  );
}

/** The deck beside its tabs on a turned phone or a tablet: the LCD (to Now Playing) and the three transport knobs. */
function DeckMini({ track }: { track: AppTrack }) {
  const styles = useStyles();
  const d = deckPalette(useColors());
  const { mode, label } = usePlayButton();
  const casting = useStore(castStore, (s) => !!s.name);
  const { pan, x, y } = useMiniPan();
  const dragged = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() * 0.6 }, { translateY: Math.max(y.get() * 0.2, -8) }],
    opacity: interpolate(Math.abs(x.get()), [0, 160], [1, 0.4], 'clamp'),
  }));
  return (
    <View style={styles.mini}>
      <GestureDetector gesture={pan}>
        <View style={styles.miniScreen}>
          <Pressable accessibilityRole="button" accessibilityLabel={nowPlayingLabel(track.title, track.artist, Platform.OS === 'web')} onPress={nav.player}>
            <LcdPanel style={styles.miniLcd}>
              <View style={styles.clip}>
                <Animated.View style={[styles.fill, dragged]}>
                  <LcdReadout track={track} playing={mode !== 'play'} height={19} bars={14} />
                  <View style={styles.lcdTitle}>
                    <LcdTitle text={lcdTitleOf(track)} size={15} />
                  </View>
                </Animated.View>
              </View>
            </LcdPanel>
          </Pressable>
        </View>
      </GestureDetector>
      {casting ? <CastButton /> : null}
      <KnobButton icon="play-skip-back" label="Previous song" size={32} iconSize={15} onPress={player.previous} />
      <KnobButton icon={mode === 'play' ? 'play' : 'pause'} label={label} busy={mode === 'busy'} size={36} iconSize={17} lit onPress={player.togglePlay}>
        {mode === 'busy' ? <BusyRing size={34} stroke={2.5} color={d.glyph} /> : null}
      </KnobButton>
      <KnobButton icon="play-skip-forward" label="Next song" size={32} iconSize={15} onPress={player.next} />
    </View>
  );
}

/** The "1" on the repeat button while one song repeats. */
export function RepeatOne() {
  const styles = useStyles();
  return (
    <View pointerEvents="none" style={styles.one}>
      <Text style={styles.oneText} maxFontSizeMultiplier={1}>
        1
      </Text>
    </View>
  );
}

const WELL_W = 164;
const TRANSPORT_H = 40;

/** The recess the transport buttons sit in, with its swept right edge. */
function Well({ from, to }: { from: string; to: string }) {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0 }}>
      <Svg width={WELL_W} height={TRANSPORT_H} viewBox={`0 0 ${WELL_W} ${TRANSPORT_H}`}>
        <Defs>
          <LinearGradient id="deck-well" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={from} />
            <Stop offset="1" stopColor={to} />
          </LinearGradient>
        </Defs>
        <Path d={`M0 0H134C148 0 144 ${TRANSPORT_H} ${WELL_W} ${TRANSPORT_H}H0Z`} fill="url(#deck-well)" />
      </Svg>
    </View>
  );
}

/**
 * Both faces of a tab button are drawn, the lit one over the metal one. On a phone its opacity follows the pager on the
 * native driver, so a swipe lights the next button as the page moves; the web has no native driver (its Animated
 * re-renders on every frame), so there it fades when the tab changes.
 */
function TabFace({ tab, index, focused, position }: { tab: (typeof TABS)[string]; index: number; focused: boolean; position: TabPosition }) {
  const styles = useStyles();
  const d = deckPalette(useColors());
  const pill = useMetalPill();
  const lit = useMemo(
    () =>
      Platform.OS === 'web'
        ? null
        : { opacity: position.interpolate({ inputRange: [index - 1, index, index + 1], outputRange: [0, 1, 0], extrapolate: 'clamp' }) },
    [position, index],
  );
  const face = (color: string, icon: typeof tab.icon) => (
    <>
      <Icon name={icon} size={16} color={color} strokeWidth={2.4} />
      <Text variant="caption" color={color} style={styles.tabText} numberOfLines={1} maxFontSizeMultiplier={1.2}>
        {tab.label}
      </Text>
    </>
  );
  return (
    <View style={styles.tabRing}>
      <View style={[pill.metal, styles.tabFace]}>{face(d.ink, tab.icon)}</View>
      <RNAnimated.View
        pointerEvents="none"
        aria-hidden
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[pill.lit, styles.tabFace, styles.tabLit, lit ?? [styles.webFade, { opacity: focused ? 1 : 0 }]]}>
        {face(d.lit, tab.iconActive)}
      </RNAnimated.View>
    </View>
  );
}

const useStyles = makeStyles((colors) => {
  const d = deckPalette(colors);
  return {
    player: { paddingTop: 5, backgroundColor: d.m2, ...gradientFill([d.m2, d.m3]) },
    lcd: { height: 51, marginHorizontal: 8 },
    castLcd: { height: 51, marginLeft: 8, marginRight: 48 },
    cast: { position: 'absolute', top: 8, right: 2 },
    // Clips the readout while it is dragged, square: the panel's rounded clip would be redrawn with every playback tick.
    fill: { flex: 1 },
    clip: { flex: 1, overflow: 'hidden' },
    lcdTitle: { height: 20, justifyContent: 'center' },
    seek: { marginHorizontal: 12 },
    transport: { height: TRANSPORT_H, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    well: { width: WELL_W, height: TRANSPORT_H, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 11 },
    modes: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingRight: 10 },
    one: { position: 'absolute', right: 1, bottom: 0, minWidth: 10, height: 10, borderRadius: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: d.ink },
    oneText: { color: d.m1, fontSize: 8, lineHeight: 10, fontWeight: '800', includeFontPadding: false },
    tabs: {
      height: DECK_TABS_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 9,
      borderTopWidth: 1,
      borderTopColor: d.edge,
      backgroundColor: d.m2,
      ...gradientFill([d.m1, d.m2]),
    },
    tab: { flex: 1 },
    shellRow: { backgroundColor: d.m2, borderTopWidth: 1, borderTopColor: d.edge },
    rowBody: { flexDirection: 'row-reverse', alignItems: 'center' },
    tabsRow: { height: DECK_ROW_HEIGHT, borderTopWidth: 0 },
    tabsBeside: { width: ROW_NAV_WIDTH },
    tabsAlone: { flex: 1 },
    mini: { flex: 1, height: DECK_ROW_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: 8, backgroundColor: d.m2, ...gradientFill([d.m1, d.m2]) },
    miniScreen: { flex: 1, minWidth: 0, marginLeft: 6 },
    miniLcd: { height: 46 },
    tabRing: { height: 36, borderRadius: 18, padding: 1.5, backgroundColor: d.ring },
    tabFace: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
    tabLit: { position: 'absolute', top: 1.5, left: 1.5, right: 1.5, bottom: 1.5 },
    webFade: { transitionProperty: 'opacity', transitionDuration: '160ms' } as ViewStyle,
    tabText: { fontWeight: '600' },
    foot: { backgroundColor: d.m2 },
  };
});
