import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Keyboard, ScrollView, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create, useStore } from 'zustand';

import { fileStorageSupported, usePlayer } from '@/core';
import { kv } from '@/core/settings';

import { CHROME_GAP, useChromeStyle } from '../chrome';
import { libraryListInset, libraryRailBottom, LIBRARY_RAIL_HEIGHT } from '../chrome-geometry';
import { isSection, LIBRARY_SECTION_KEY, resolveSection, sectionsFor, type LibrarySection } from '../library-sections';
import { useGutter, useIsWide } from '../layout';
import { makeStyles, space, useColors, withAlpha } from '../theme';
import { Chip } from './Chip';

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
function useKeyboardOpen(): boolean {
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
  const chrome = useChromeStyle();
  const insets = useSafeAreaInsets();
  const hasTrack = usePlayer((s) => s.current !== null);
  const rail = !useIsWide();
  return libraryListInset(chrome, insets.bottom, hasTrack, rail);
}

const MOVE_MS = 240;
const FADE_W = space.xl;
/** How far above the chips the artwork starts to fade. */
const SCRIM_RISE = space.xxl + space.lg;
/** How far the backing runs below the rail: into the opaque pill under it (floating), or only to the pill's edge, which would show a seam through glass. */
const SCRIM_DROP_OPAQUE = CHROME_GAP + space.xl;
const SCRIM_DROP_GLASS = CHROME_GAP;

/**
 * The Library's section chips, at thumb height just above the mini player and the navigation. Classic has it
 * in the page's flow; the floating styles lay it over the page at the chrome's inset, on a fade of the
 * background. It lives in the page, so it slides away with it when you swipe to Search.
 */
export function LibrarySectionRail({ section, onSelect }: { section: LibrarySection; onSelect: (s: LibrarySection) => void }) {
  const styles = useStyles();
  const colors = useColors();
  const gutter = useGutter();
  const chrome = useChromeStyle();
  const insets = useSafeAreaInsets();
  const hasTrack = usePlayer((s) => s.current !== null);
  const keyboard = useKeyboardOpen();
  const floating = chrome !== 'classic';
  const bottomTarget = libraryRailBottom(chrome, insets.bottom, hasTrack);
  // The mini player coming or going slides the rail instead of jumping it.
  const bottom = useSharedValue(bottomTarget);
  useEffect(() => {
    bottom.set(withTiming(bottomTarget, { duration: MOVE_MS, easing: Easing.out(Easing.cubic) }));
  }, [bottom, bottomTarget]);
  const slide = useAnimatedStyle(() => ({ bottom: bottom.get() }));

  const scroller = useRef<ScrollViewInstance>(null);
  const spans = useRef(new Map<string, { x: number; w: number }>());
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
  const fadeLeft = more && offset > 4;
  const fadeRight = more && offset < content - viewport - 4;
  // The backing the chips float on. Under the opaque floating pills it matches their own scrim; under glass it is a touch lighter so the blur still has something to show.
  const strength = chrome === 'floating' ? 0.94 : 0.88;
  const drop = chrome === 'floating' ? SCRIM_DROP_OPAQUE : SCRIM_DROP_GLASS;
  // Fully backed from the top edge of the chips down; the artwork fades in over the rise above them.
  const solidAt = (SCRIM_RISE + space.sm) / (SCRIM_RISE + LIBRARY_RAIL_HEIGHT + drop);
  const solid = withAlpha(colors.bg, 1);
  const clear = withAlpha(colors.bg, 0);

  const row = (
    <View style={styles.row}>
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
        contentContainerStyle={[styles.chips, { paddingHorizontal: gutter }]}>
        {sectionsFor(fileStorageSupported).map((s) => (
          <View key={s.key} onLayout={(e) => spans.current.set(s.key, { x: e.nativeEvent.layout.x, w: e.nativeEvent.layout.width })}>
            <Chip label={s.label} selected={section === s.key} onPress={() => onSelect(s.key)} />
          </View>
        ))}
      </ScrollView>
      {fadeLeft ? <LinearGradient pointerEvents="none" colors={[solid, clear]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.edge, styles.edgeLeft]} /> : null}
      {fadeRight ? <LinearGradient pointerEvents="none" colors={[clear, solid]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.edge, styles.edgeRight]} /> : null}
    </View>
  );

  // With the keyboard up the page is the filter box's. The row stays mounted (collapsed, or see-through) so its scroll position survives.
  if (!floating) return <View style={keyboard ? styles.collapsed : null}>{row}</View>;
  return (
    <Animated.View pointerEvents={keyboard ? 'none' : 'box-none'} style={[styles.floating, keyboard && styles.hidden, slide]}>
      <LinearGradient
        pointerEvents="none"
        colors={[clear, withAlpha(colors.bg, 0.8 * strength), withAlpha(colors.bg, strength)]}
        locations={[0, solidAt * 0.6, solidAt]}
        style={[styles.backdrop, { bottom: -drop }]}
      />
      {row}
    </Animated.View>
  );
}

export { LIBRARY_RAIL_HEIGHT };

const useStyles = makeStyles(() => ({
  floating: { position: 'absolute', left: 0, right: 0, height: LIBRARY_RAIL_HEIGHT },
  // Reaches above the rail so rows fade out behind it instead of being cut off; its bottom is set where it is used.
  backdrop: { position: 'absolute', left: 0, right: 0, top: -SCRIM_RISE },
  hidden: { opacity: 0 },
  collapsed: { height: 0, overflow: 'hidden' },
  row: { height: LIBRARY_RAIL_HEIGHT },
  chips: { gap: space.sm, alignItems: 'center', height: LIBRARY_RAIL_HEIGHT },
  edge: { position: 'absolute', top: 0, bottom: 0, width: FADE_W },
  edgeLeft: { left: 0 },
  edgeRight: { right: 0 },
}));
