import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { Animated as RNAnimated, Keyboard, Platform, ScrollView, StyleSheet, useWindowDimensions, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create, useStore } from 'zustand';

import { fileStorageSupported } from '@/core';
import { kv } from '@/core/settings';

import { BlursScope, CHROME_GAP, ChromeSurface, easedFade, useChromeLook, useChromeMinimized, useChromeRow, useChromeStyle, usePillGeometry, useSelectionInset, useShowsMini } from '../chrome';
import { isDocked, libraryListInset, libraryRailBottom, LIBRARY_RAIL_HEIGHT, LIBRARY_TRACK_HEIGHT, LIBRARY_TRACK_PAD } from '../chrome-geometry';
import { isSection, LIBRARY_SECTION_KEY, resolveSection, sectionsFor, type LibrarySection } from '../library-sections';
import { useGutter, useIsWide, useScreenShape } from '../layout';
import { useLiquidIndicator } from '../liquid';
import { makeStyles, metalOf, metalShade, space, useColors, withAlpha } from '../theme';
import { Chip } from './Chip';
import { DockedPeek } from './Mascot';
import { useTabPosition } from '../tab-position';

/** The last Library section, kept across launches (`library.section`). */
const remembered = create<{ section: string | undefined }>(() => ({ section: kv.getString(LIBRARY_SECTION_KEY) }));

function remember(section: LibrarySection) {
  if (remembered.getState().section === section) return;
  kv.set(LIBRARY_SECTION_KEY, section);
  remembered.setState({ section });
}

/**
 * The Library section on show, and how to change it. The route param is the single source of truth, so a
 * shortcut (Home → Liked) always wins over a stale chip; without one, phones show the last section. The wide
 * layout has its own sidebar and keeps Playlists as its default.
 */
export function useLibrarySection(): { section: LibrarySection; select: (s: LibrarySection) => void } {
  const params = useLocalSearchParams<{ filter?: string }>();
  const wide = useIsWide();
  const stored = useStore(remembered, (s) => s.section);
  const section = resolveSection(params.filter, wide ? undefined : stored, fileStorageSupported);
  const shortcut = isSection(params.filter, fileStorageSupported) ? params.filter : undefined;
  useEffect(() => {
    if (shortcut && !wide) remember(shortcut);
  }, [shortcut, wide]);
  return {
    section,
    select: (s) => {
      if (!wide) remember(s);
      router.setParams({ filter: s });
    },
  };
}

/** Whether the on-screen keyboard is up (the rail steps out of its way). */
export function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const a = Keyboard.addListener('keyboardDidShow', () => setOpen(true));
    const b = Keyboard.addListener('keyboardDidHide', () => setOpen(false));
    return () => {
      a.remove();
      b.remove();
    };
  }, []);
  return open;
}

/** Bottom padding for a Library list: the chrome, plus the floating section rail. */
export function useLibraryInset(): number {
  const chrome = useChromeLook();
  const insets = useSafeAreaInsets();
  const hasTrack = useShowsMini();
  // A turned phone has the chips beside the title instead (see the Library screen).
  const { short, row } = useScreenShape();
  const rail = !useIsWide() && !short;
  return libraryListInset(chrome, insets.bottom, hasTrack, rail, row) + useSelectionInset('tabs');
}

const MOVE_MS = 240;
const FADE_W = space.xl;
/** How far above the chips the artwork starts to fade. */
const SCRIM_RISE = space.xxl + space.lg;
/** The chips' top edge, from the rail's bottom: the backing is solid from here down. */
const CHIPS_TOP = LIBRARY_RAIL_HEIGHT - space.sm;

const INDICATOR_MS = 220;

/**
 * The Library's section chips, at thumb height just above the mini player and the navigation. Classic has it
 * in the page's flow; the floating styles lay it over the page at the chrome's inset, on a fade of the
 * background. It lives in the page, so it slides away with it when you swipe to Search.
 *
 * Expressive holds the chips in one glass pill track like the navigation pill, blurring the list behind it,
 * with the selected chip marked by a sliding indicator. The rail is part of the content Android blurs and a view
 * can't blur its own target, so there it blurs `blurTarget`: the screen's `BlurScope` around the list.
 */
export function LibrarySectionRail({
  section,
  onSelect,
  blurTarget,
}: {
  section: LibrarySection;
  onSelect: (s: LibrarySection) => void;
  blurTarget: RefObject<ComponentRef<typeof View> | null>;
}) {
  const styles = useStyles();
  const colors = useColors();
  const gutter = useGutter();
  const chrome = useChromeStyle();
  const insets = useSafeAreaInsets();
  const hasTrack = useShowsMini();
  const keyboard = useKeyboardOpen();
  const floating = !isDocked(chrome);
  const pilled = chrome === 'expressive';
  const look = useChromeLook();
  const { droplet } = useLiquidIndicator();
  const minimized = useChromeMinimized();
  const g = usePillGeometry();
  const bottomTarget = libraryRailBottom(look, insets.bottom, hasTrack, minimized, useChromeRow());
  // The mini player coming or going slides the rail instead of jumping it.
  const bottom = useSharedValue(bottomTarget);
  useEffect(() => {
    bottom.set(withTiming(bottomTarget, { duration: MOVE_MS, easing: Easing.out(Easing.cubic) }));
  }, [bottom, bottomTarget]);
  const slide = useAnimatedStyle(() => ({ bottom: bottom.get() }));
  // The backing the opaque floating chips sit on: the artwork fades out over SCRIM_RISE above them and is fully hidden from
  // their top edge to the screen's bottom. It is its own layer sized from the screen's bottom (not a child overflowing the
  // rail), so it never leaves a strip of artwork between the chips and the pill. Expressive's glass track hides nothing:
  // its backing only stops touches, from the track's top edge to the top pill.
  const backing = useAnimatedStyle(() => {
    const railBottom = bottom.get();
    const base = pilled ? railBottom - CHROME_GAP : 0;
    const top = pilled ? railBottom + LIBRARY_TRACK_HEIGHT : railBottom + CHIPS_TOP + SCRIM_RISE;
    return { bottom: base, height: top - base };
  });

  // Docked on native: what Bled peeks from behind stays put while the page slides (see DockedPeek).
  const tab = useTabPosition('library');
  const { width } = useWindowDimensions();
  const pinned = useMemo(() => {
    const i = tab.index;
    if (floating || i < 0 || Platform.OS === 'web') return null;
    const range = [i - 1, i, i + 1];
    return {
      opacity: tab.position.interpolate({ inputRange: range, outputRange: [0, 1, 0], extrapolate: 'clamp' }),
      transform: [{ translateX: tab.position.interpolate({ inputRange: range, outputRange: [-width, 0, width] }) }],
    };
  }, [floating, tab.index, tab.position, width]);

  const stopsTouches = pilled && tab.focused && !keyboard;

  const scroller = useRef<ScrollViewInstance>(null);
  const spans = useRef(new Map<string, { x: number; w: number }>());
  // The track's indicator slides to the selected chip; the first placement (and a fresh row) jumps.
  const indicatorX = useSharedValue(0);
  const indicatorW = useSharedValue(0);
  const placed = useRef(false);
  const [measured, setMeasured] = useState(0);
  useEffect(() => {
    const span = spans.current.get(section);
    if (!pilled || !span) return;
    const move = (v: number) => (placed.current ? withTiming(v, { duration: INDICATOR_MS, easing: Easing.out(Easing.cubic) }) : v);
    indicatorX.set(move(span.x));
    indicatorW.set(move(span.w));
    placed.current = true;
  }, [pilled, section, measured, indicatorX, indicatorW]);
  const indicator = useAnimatedStyle(() => ({ width: indicatorW.get(), transform: [{ translateX: indicatorX.get() }] }));
  const [viewport, setViewport] = useState(0);
  const [content, setContent] = useState(0);
  const [offset, setOffset] = useState(0);
  const centre = (key: string, animated: boolean, width = viewport) => {
    const span = spans.current.get(key);
    if (!span || !width) return;
    scroller.current?.scrollTo({ x: Math.max(0, span.x + span.w / 2 - width / 2), animated });
  };
  // Bring the selected chip into view when it changes from elsewhere too (a Home shortcut), and once the row is measured.
  useEffect(() => {
    centre(section, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, viewport, content]);

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const x = Math.round(e.nativeEvent.contentOffset.x);
    setOffset((prev) => (Math.abs(prev - x) >= 4 || x <= 0 ? x : prev));
  };
  const more = content - viewport > 1;
  // The edge fades match the page the chips scroll over. The glass track has none: its round ends clip the chips.
  const fadeLeft = !pilled && more && offset > 4;
  const fadeRight = !pilled && more && offset < content - viewport - 4;
  // Silver, docked: the row is the bottom edge of the metal window the list sits in.
  const metal = colors.silver && !floating;
  const edge = metal ? colors.surface3 : colors.bg;
  const edgeSolid = withAlpha(edge, 1);
  const edgeClear = withAlpha(edge, 0);

  const row = (
    <View style={pilled ? styles.trackClip : [styles.row, metal && styles.metalRow]}>
      <ScrollView
        ref={scroller}
        horizontal
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={32}
        onScroll={onScroll}
        onLayout={(e: LayoutChangeEvent) => {
          // Also on a fresh ScrollView (a nav-style switch rebuilds the tree), whose offset starts at 0.
          const w = e.nativeEvent.layout.width;
          setViewport(w);
          centre(section, false, w);
        }}
        onContentSizeChange={(w) => {
          setContent(w);
          centre(section, false);
        }}
        contentContainerStyle={pilled ? [styles.trackChips, { paddingHorizontal: g.navPad }] : [styles.chips, { paddingHorizontal: gutter }]}>
        {pilled ? <Animated.View pointerEvents="none" style={[styles.indicator, look === 'liquid' && droplet, indicator]} /> : null}
        {sectionsFor(fileStorageSupported).map((s) => (
          <View
            key={s.key}
            onLayout={(e) => {
              spans.current.set(s.key, { x: e.nativeEvent.layout.x, w: e.nativeEvent.layout.width });
              if (pilled) setMeasured((n) => n + 1);
            }}>
            <Chip label={s.label} selected={section === s.key} onPress={() => onSelect(s.key)} inTrack={pilled} />
          </View>
        ))}
      </ScrollView>
      {fadeLeft ? <LinearGradient pointerEvents="none" colors={[edgeSolid, edgeClear]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.edge, styles.edgeLeft]} /> : null}
      {fadeRight ? <LinearGradient pointerEvents="none" colors={[edgeClear, edgeSolid]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.edge, styles.edgeRight]} /> : null}
    </View>
  );

  const body = pilled ? (
    <View pointerEvents="box-none" style={[styles.trackRow, { paddingHorizontal: g.margin }]}>
      <BlursScope target={blurTarget}>
        <ChromeSurface inContent radius={LIBRARY_TRACK_HEIGHT / 2} style={styles.track}>
          {row}
        </ChromeSurface>
      </BlursScope>
    </View>
  ) : (
    row
  );

  // With the keyboard up the page is the filter box's. The row stays mounted (collapsed, or see-through) so its scroll position survives.
  if (!floating) {
    return (
      <View style={keyboard ? styles.collapsed : metal ? styles.metalFoot : null}>
        {/* Behind the chips, and held still while the page slides, like the band below. */}
        <RNAnimated.View pointerEvents="none" style={[StyleSheet.absoluteFill, pinned]}>
          <DockedPeek />
        </RNAnimated.View>
        {row}
      </View>
    );
  }
  return (
    <>
      {/* Expressive: the gaps beside and under the track stop touches, like the dock's, but only while the Library is the settled tab. */}
      <Animated.View pointerEvents={stopsTouches ? 'auto' : 'none'} style={[styles.backing, stopsTouches && styles.touchStop, keyboard && styles.hidden, backing]}>
        {pilled ? null : (
          <>
            <LinearGradient {...easedFade(colors.bg)} style={styles.rise} />
            <View style={styles.solid} />
          </>
        )}
      </Animated.View>
      <Animated.View pointerEvents={keyboard ? 'none' : 'box-none'} style={[styles.floating, keyboard && styles.hidden, slide]}>
        {body}
      </Animated.View>
    </>
  );
}

export { LIBRARY_RAIL_HEIGHT };

const useStyles = makeStyles((c) => ({
  floating: { position: 'absolute', left: 0, right: 0, height: LIBRARY_RAIL_HEIGHT },
  // Positioned and sized from the screen's bottom in the component (see `backing`).
  backing: { position: 'absolute', left: 0, right: 0 },
  rise: { height: SCRIM_RISE },
  solid: { flex: 1, backgroundColor: c.bg },
  // A background nobody can see: gesture handler lets touches through a view without one (see ChromeDock).
  touchStop: { backgroundColor: 'rgba(0,0,0,0.004)' },
  hidden: { opacity: 0 },
  collapsed: { height: 0, overflow: 'hidden' },
  row: { height: LIBRARY_RAIL_HEIGHT },
  metalRow: { borderWidth: 1.5, borderColor: metalOf(c).edge, borderBottomWidth: 0, marginHorizontal: space.sm, backgroundColor: c.surface3 },
  // Carries the metal backdrop's bottom shade on past the page, which ends above this row.
  metalFoot: { backgroundColor: metalShade(c) },
  chips: { gap: space.sm, alignItems: 'center', height: LIBRARY_RAIL_HEIGHT },
  // The track sits at the rail's bottom, so the pill below is a `CHROME_GAP` away, as between the pills themselves.
  trackRow: { height: LIBRARY_RAIL_HEIGHT, justifyContent: 'flex-end' },
  track: { height: LIBRARY_TRACK_HEIGHT },
  trackClip: { flex: 1, overflow: 'hidden', borderRadius: LIBRARY_TRACK_HEIGHT / 2 },
  trackChips: { gap: space.xs, alignItems: 'center', height: LIBRARY_TRACK_HEIGHT },
  indicator: { position: 'absolute', top: LIBRARY_TRACK_PAD, left: 0, height: LIBRARY_TRACK_HEIGHT - LIBRARY_TRACK_PAD * 2, borderRadius: 999, backgroundColor: c.track },
  edge: { position: 'absolute', top: 0, bottom: 0, width: FADE_W },
  edgeLeft: { left: 0 },
  edgeRight: { right: 0 },
}));
