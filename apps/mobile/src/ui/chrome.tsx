import { BlurTargetView, BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { createContext, useContext, useRef, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore } from 'zustand';

import { useNavStyle, usePlayer, type NavStyle } from '@/core';

import { useIsWide } from './layout';
import { bandMaskSvg, CHROME_GAP, chromeInset, dockBottom, pillGeometryFor, selectionInset, type BandPill, type ChromeLook, type PillGeometry } from './chrome-geometry';
import { minimizeStore } from './chrome-minimize';
import { LiquidSurface, useLiquidBand, useOpaqueGlass } from './liquid';
import { isIosWeb } from './platform';
import { useIsSelecting } from './selection';
import { gradientFill, isLcd, makeStyles, metalOf, SILVER_EDGE_WIDTH, space, useColors, withAlpha } from './theme';

export { CHROME_GAP, type ChromeLook, type PillGeometry };

/**
 * Bottom chrome of the phone layout: the tab navigation and the mini player.
 *
 * - `classic`: a docked bar in the layout flow; content ends above it.
 * - `floating`: pills floating over the content, which scrolls underneath.
 * - `glass`: the same pills, translucent, blurring whatever is behind them.
 * - `deck`: docked like Classic, drawn as a hardware player (see components/Deck.tsx).
 * - `expressive`: slimmer translucent pills in One UI 8.5 / Material 3 Expressive proportions.
 *
 * The wide layout has a sidebar and a player bar instead, so it always reports `classic`.
 */
export function useChromeStyle(): NavStyle {
  const style = useNavStyle();
  return useIsWide() ? 'classic' : style;
}

/**
 * `useChromeStyle`, with Glass told apart as `liquid` on iPhone/iPad web: the same setting renders Apple's Liquid Glass
 * there (see liquid.tsx), with Apple's proportions. Every other platform and style reports its own style.
 */
export function useChromeLook(): ChromeLook {
  const style = useChromeStyle();
  return style === 'glass' && isIosWeb ? 'liquid' : style;
}

/** Liquid Glass's tab bar is folded into its active tab's button (see chrome-minimize.ts); never on other looks. */
export function useChromeMinimized(): boolean {
  const liquid = useChromeLook() === 'liquid';
  return useStore(minimizeStore, (s) => s.minimized) && liquid;
}

export function usePillGeometry(): PillGeometry {
  return pillGeometryFor(useChromeLook());
}

/** Styles whose pills are translucent and blur the content behind them. */
function blursBehind(style: ChromeLook): boolean {
  return style === 'glass' || style === 'expressive' || style === 'liquid';
}
/** Height over which rows fade out above the floating pills, and how far they fade. */
const DOCK_FADE = space.xxl;
const SCRIM = 0.9;
/**
 * Glass and Expressive hide the page in the gaps around the pills behind a band that runs to the screen's bottom. Its
 * top edge starts at the top pill's top edge and fades in behind that pill, less than half its height, so nothing dark
 * shows above the pills and the band is solid by the time the pill's round ends leave a gap. Every pill (and the
 * Library's chip track) is taller than twice this.
 */
export const PILL_FADE = space.lg;
/** Opacity steps of a smooth (eased) fade, so the band's top edge doesn't read as a line. */
const EASE = [0, 0.04, 0.16, 0.5, 0.84, 0.96, 1] as const;
const EASE_AT = [0, 1 / 6, 2 / 6, 3 / 6, 4 / 6, 5 / 6, 1] as const;

/** A gradient from clear to opaque `hex` with an eased (smoothstep-like) ramp, which doesn't band like a straight one. */
export function easedFade(hex: string): { colors: [string, string, ...string[]]; locations: [number, number, ...number[]] } {
  return { colors: EASE.map((a) => withAlpha(hex, a)) as [string, string, ...string[]], locations: [...EASE_AT] as [number, number, ...number[]] };
}

/**
 * Extra bottom padding a scrolling screen needs so its last rows clear the floating chrome; 0 with the
 * classic bar. `tabs` screens sit under the navigation pill and the mini player, `detail` screens (which
 * already pad the safe area) only under the mini player.
 */
export function useChromeInset(kind: 'tabs' | 'detail'): number {
  const chrome = useChromeLook();
  const insets = useSafeAreaInsets();
  const hasTrack = useShowsMini();
  return chromeInset(chrome, kind, insets.bottom, hasTrack) + useSelectionInset(kind);
}

/** A song is loaded and the mini player shows: it gives way to the selection bar while songs are being selected. */
export function useShowsMini(): boolean {
  const hasTrack = usePlayer((s) => s.current !== null);
  const selecting = useIsSelecting();
  return hasTrack && !selecting;
}

/** What a list pads further while the selection bar is up (see `selectionInset`); 0 otherwise. */
export function useSelectionInset(kind: 'tabs' | 'detail'): number {
  const chrome = useChromeLook();
  const insets = useSafeAreaInsets();
  const wide = useIsWide();
  const selecting = useIsSelecting();
  return selecting ? selectionInset(chrome, kind, insets.bottom, wide) : 0;
}

/**
 * The band behind the glass pills on web: the page behind it blurred (so rows never read as rows) under a tint of the
 * page color, with its top edge masked into a fade. A sibling of the pills, never their parent: a backdrop-filter
 * element is the backdrop of everything inside it, so a pill in it could not see the page any more.
 */
const WEB_BAND = { backdropFilter: 'blur(16px)' } as ViewStyle;
function webBandMask(fade: number): ViewStyle {
  return { maskImage: `linear-gradient(to bottom, ${EASE.map((a, i) => `rgba(0,0,0,${a}) ${Math.round(EASE_AT[i] * fade)}px`).join(', ')})` } as ViewStyle;
}

/**
 * The gaps around the pills are the solid page colour, as on Android. In a browser the pills see whatever is painted
 * behind them, so the solid layer has a hole at each pill: only the light band above shows through the glass.
 */
function webGapMask(pills: readonly BandPill[], margin: number, fade: number): ViewStyle {
  return { maskImage: `url("data:image/svg+xml,${encodeURIComponent(bandMaskSvg(pills, margin, fade, EASE, EASE_AT)).replace(/[()']/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}")`, maskRepeat: 'no-repeat' } as ViewStyle;
}

/** Browsers blur what is painted behind the element. Strong enough that text behind never reads as text. */
const WEB_BLUR = { backdropFilter: 'blur(26px) saturate(170%)' } as ViewStyle;
/** Expressive's softer frost. */
const WEB_BLUR_SOFT = { backdropFilter: 'blur(20px) saturate(170%)' } as ViewStyle;

/** The selection bar's frost: heavy, so the screen's header behind it is a soft wash and not blurred shapes. */
const WEB_BLUR_BAR = { backdropFilter: 'blur(40px) saturate(150%)' } as ViewStyle;
/** Android: radius = intensity / reduction factor (3), on a downscaled copy; the regular pills use 16 / 2. */
const BAR_BLUR = 120;
/** The selection bar's tint, and the fade below it (see `barTail`). */
const BAR_TINT = 0.74;
const BAR_FADE = space.xxl;

/** From the bar's tint to clear, eased, so the bar's bottom has no edge for the eye to catch. */
function barTail(hex: string) {
  return {
    colors: [...EASE].reverse().map((a) => withAlpha(hex, a * BAR_TINT)) as [string, string, ...string[]],
    locations: [...EASE_AT] as [number, number, ...number[]],
  };
}

type Target = RefObject<ComponentRef<typeof View> | null>;
const BlurTargetContext = createContext<Target | null>(null);

/** Android blurs a view it is told about, not what is on screen behind the surface; before 12 it cannot. */
const NATIVE_BLUR = Platform.OS === 'android';
const CAN_BLUR = Platform.OS !== 'android' || Number(Platform.Version) >= 31;

/**
 * A screen's content plus the chrome drawn over it. With glass on Android the content is the blur target,
 * so the chrome has to be a sibling of it (`overlay`), never a child.
 */
export function ChromeHost({ children, overlay }: { children: ReactNode; overlay?: ReactNode }) {
  const styles = useStyles();
  const chrome = useChromeStyle();
  const target = useRef<ComponentRef<typeof View>>(null);
  const blurs = NATIVE_BLUR && blursBehind(chrome);
  // The content's wrapper must keep its type across nav-style switches: Android's blur target is the same view
  // whether or not a pill blurs it (a target nobody blurs costs nothing). Swapping it for a plain View on a
  // switch remounted the whole tab pager, which came back out of step with the router (screen on Library,
  // tab bar on Home, Home press ignored).
  const Content = NATIVE_BLUR ? BlurTargetView : View;
  return (
    <View style={styles.fill}>
      <Content ref={target} style={styles.content}>
        {children}
      </Content>
      <BlurTargetContext.Provider value={blurs ? target : null}>{overlay}</BlurTargetContext.Provider>
    </View>
  );
}

/**
 * Pins floating chrome to the bottom of a `ChromeHost`. Touches above the pills fall through to the page; from the top
 * pill down (the gaps, the margins, the strip under the pills) the page is hidden, so touches there stop at the dock
 * instead of reaching a row nobody can see.
 * `railAbove`: the Library's chip track is just above the pills, and its own band ends solid at the top pill's edge,
 * so the dock's band starts solid there too (a fade would leave a seam beside the pills).
 * `pills`: the pills in it, top to bottom.
 */
export function ChromeDock({ children, pills, railAbove }: { children: ReactNode; pills: readonly BandPill[]; railAbove?: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  const chrome = useChromeLook();
  const g = usePillGeometry();
  const insets = useSafeAreaInsets();
  const fade = railAbove ? 0 : PILL_FADE;
  return (
    <View pointerEvents="box-none" style={[styles.dock, { paddingHorizontal: g.margin, paddingBottom: dockBottom(g, insets.bottom) }]}>
      {chrome === 'floating' ? (
        // Opaque pills over moving rows: the rows fade out as they pass behind. Glass wants them visible.
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <LinearGradient colors={[withAlpha(colors.bg, 0), withAlpha(colors.bg, SCRIM)]} style={styles.fade} />
          <View style={styles.scrim} />
        </View>
      ) : blursBehind(chrome) && !(chrome === 'liquid' && railAbove) ? (
        // Glass pills blur the page itself (Android: the blur target, web: what is behind them), so the page has to be
        // hidden around them rather than under them: a band between and below the pills, drawn behind them.
        // Liquid Glass over the Library has no band of its own: a backdrop blur only samples what is inside its own box, so
        // two bands meeting under the chip track left a hard seam where bright artwork smeared into one and not the other.
        // The rail's band runs down to the screen's bottom instead (see LibrarySectionRail).
        <GlassBand fade={fade} pills={pills} style={[styles.band, { top: DOCK_FADE }]} />
      ) : null}
      {chrome === 'classic' ? null : <View style={[styles.band, styles.touchStop, { top: DOCK_FADE }]} />}
      {children}
    </View>
  );
}

/**
 * What Glass and Expressive draw around their pills so the page never shows sharp in the gaps: clear at the top, eased
 * over `fade` into the solid page colour on Android (the pills blur their target, not this band), a blurred, masked tint
 * on web (where the pills see whatever is painted behind them) with the solid colour around `pills` (top to bottom from
 * the band's top edge). Liquid Glass keeps only its haze. Always behind the pills, never their parent.
 */
export function GlassBand({ fade, pills, style }: { fade: number; pills: readonly BandPill[]; style?: StyleProp<ViewStyle> }) {
  const styles = useStyles();
  const colors = useColors();
  const liquid = useChromeLook() === 'liquid';
  const { margin } = usePillGeometry();
  const haze = useLiquidBand();
  const opaque = useOpaqueGlass();
  return (
    <View pointerEvents="none" style={style}>
      {NATIVE_BLUR ? (
        <>
          <LinearGradient {...easedFade(colors.bg)} style={{ height: fade }} />
          <View style={styles.bandSolid} />
        </>
      ) : (
        <>
          <View style={[StyleSheet.absoluteFill, webBandMask(fade), liquid ? (opaque ? styles.bandOpaque : haze.band) : [WEB_BAND, styles.bandWeb]]} />
          {liquid ? null : <View style={[StyleSheet.absoluteFill, styles.bandGaps, webGapMask(pills, margin, fade)]} />}
        </>
      )}
    </View>
  );
}

/**
 * Part of a screen that glass inside the same screen blurs. On Android a view inside the blurred content can't blur the
 * content's own target (it is part of it), so it blurs a nested one instead. `target` is a `useRef` shared with the
 * `BlursScope` around the glass. The wrapper keeps its type across nav styles (see `ChromeHost`).
 */
export function BlurScope({ target, style, children }: { target: Target; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const Content = NATIVE_BLUR ? BlurTargetView : View;
  return (
    <Content ref={target} style={style}>
      {children}
    </Content>
  );
}

/** Glass inside this blurs `target` (a `BlurScope` it is not part of) instead of the screen's content. */
export function BlursScope({ target, children }: { target: Target; children: ReactNode }) {
  const chrome = useChromeStyle();
  return <BlurTargetContext.Provider value={NATIVE_BLUR && blursBehind(chrome) ? target : null}>{children}</BlurTargetContext.Provider>;
}

/**
 * The material of a floating pill: a tonal surface, or glass that blurs the content behind it. `inContent` is glass
 * that lives inside the screen's content (under a `BlursScope`): on Android it casts no shadow there.
 *
 * `bar` is the same material as a full-width bar along the top of the screen (the selection bar over a screen's header):
 * square, no shadow, sheen or hairline, a heavy blur and a stronger tint because text sits right on it, and a soft fade below it
 * instead of an edge.
 * Where the style has no glass it is the solid header surface.
 */
export function ChromeSurface({
  radius,
  style,
  inContent,
  bar,
  children,
}: {
  radius: number;
  style?: StyleProp<ViewStyle>;
  inContent?: boolean;
  bar?: boolean;
  children: ReactNode;
}) {
  const styles = useStyles();
  const colors = useColors();
  const chrome = useChromeLook();
  const target = useContext(BlurTargetContext);
  if (chrome === 'liquid') return <LiquidSurface radius={radius} style={style} bar={bar}>{children}</LiquidSurface>;
  if (!blursBehind(chrome)) return <View style={[bar ? styles.solidBar : styles.solid, { borderRadius: radius }, style]}>{children}</View>;
  const round = { borderRadius: radius };
  // The shadow and the clip live on different views. Android's blur draws the whole blurred screen and
  // relies on the clip to cut it to the pill; on the view that also casts the shadow, that clip leaked
  // a band of blur under the pill, over its own shadow.
  // A surface inside the content Android blurs casts no shadow: on Android a box-shadow is a RenderEffect, and one
  // inside the blur target is redrawn in every blur pass (the emulator's GPU crashed on it).
  return (
    <View style={[bar || (inContent && NATIVE_BLUR) ? null : styles.glass, round, style]}>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.clip, round]}>
        {NATIVE_BLUR ? (
          <BlurView
            blurTarget={target ?? undefined}
            blurMethod="dimezisBlurViewSdk31Plus"
            // Android derives both the blur radius (intensity / reduction) and the opacity of its own
            // tint from intensity, and the radius is applied to a downscaled copy, so a small one goes a long way.
            intensity={bar ? BAR_BLUR : 16}
            blurReductionFactor={bar ? 3 : 2}
            tint={colors.isLight ? 'light' : 'dark'}
            style={[StyleSheet.absoluteFill, round]}
          />
        ) : (
          <View style={[StyleSheet.absoluteFill, bar ? WEB_BLUR_BAR : chrome === 'expressive' ? WEB_BLUR_SOFT : WEB_BLUR]} />
        )}
        <View style={[StyleSheet.absoluteFill, bar ? styles.glassTintBar : styles.glassTint]} />
        {/* Light catching the top edge. */}
        {bar ? null : (
          <LinearGradient
            colors={[colors.isLight ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.13)', 'rgba(255,255,255,0)']}
            style={styles.sheen}
          />
        )}
      </View>
      {bar ? (
        // No edge: the bar's bottom melts into the page over an eased fade of its own tint (nothing is blurred in it).
        <LinearGradient pointerEvents="none" {...barTail(colors.surface)} style={styles.barTail} />
      ) : (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.glassEdge, round]} />
      )}
      {children}
    </View>
  );
}

/**
 * Glass for surfaces inside the content (tiles, cards, chips, buttons): translucent fill and a light edge,
 * plus a real blur on web. Inside scrolling content Android gets no blur: one native blur pass per tile
 * while scrolling costs too much, and these surfaces mostly sit on a flat background. In the Silver theme
 * the same surfaces are plates of metal instead, and dark cells on its LCD panels. Null in every other look, so
 * callers can spread it after their own surface style.
 */
export function useGlassSurface(): ViewStyle | null {
  const styles = useStyles();
  // Apple keeps glass for the navigation layer: on iPhone/iPad web the content's own surfaces stay plain.
  const colors = useColors();
  if (useChromeLook() === 'glass') return styles.surfaceGlass;
  return colors.silver ? styles.surfaceMetal : isLcd(colors) ? styles.surfaceLcd : null;
}

const useStyles = makeStyles((colors) => ({
  fill: { flex: 1 },
  surfaceGlass: {
    backgroundColor: colors.isLight ? 'rgba(255,255,255,0.5)' : 'rgba(255,255,255,0.08)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.isLight ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.16)',
    ...(NATIVE_BLUR ? null : WEB_BLUR),
  },
  surfaceMetal: { backgroundColor: colors.surface, ...gradientFill(metalOf(colors).plate), borderWidth: SILVER_EDGE_WIDTH, borderColor: metalOf(colors).edge },
  surfaceLcd: { backgroundColor: colors.surface2, borderWidth: SILVER_EDGE_WIDTH, borderColor: metalOf(colors).edge },
  content: { flex: 1, backgroundColor: colors.bg },
  dock: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: DOCK_FADE,
    gap: CHROME_GAP,
  },
  fade: { height: DOCK_FADE },
  // Starts at the first pill's top edge (the dock's top padding is DOCK_FADE) and runs to the screen's bottom.
  band: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  bandSolid: { flex: 1, backgroundColor: colors.bg },
  // Gesture handler (the rows' pressables) lets a touch through a view with no background, so the touch stop has a
  // background nobody can see: core RN alone would stop at any view.
  touchStop: { backgroundColor: 'rgba(0,0,0,0.004)' },
  bandWeb: { backgroundColor: withAlpha(colors.bg, 0.32) },
  bandGaps: { backgroundColor: colors.bg },
  bandOpaque: { backgroundColor: withAlpha(colors.bg, 0.92) },
  scrim: { flex: 1, backgroundColor: withAlpha(colors.bg, SCRIM) },
  solid: {
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    boxShadow: colors.isLight ? '0 6px 20px rgba(0,0,0,0.14)' : '0 8px 24px rgba(0,0,0,0.45)',
  },
  solidBar: { backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
  glass: {
    boxShadow: colors.isLight ? '0 8px 28px rgba(0,0,0,0.16)' : '0 10px 32px rgba(0,0,0,0.5)',
  },
  clip: { overflow: 'hidden' },
  glassEdge: { borderWidth: 1, borderColor: colors.isLight ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.14)' },
  glassTintBar: { backgroundColor: withAlpha(colors.surface, !CAN_BLUR ? 0.94 : BAR_TINT) },
  barTail: { position: 'absolute', left: 0, right: 0, bottom: -BAR_FADE, height: BAR_FADE },
  // Keeps text readable over any artwork. Without a working blur the tint has to do it alone.
  glassTint: { backgroundColor: withAlpha(colors.surface2, !CAN_BLUR ? 0.94 : NATIVE_BLUR ? 0.34 : 0.45) },
  sheen: { position: 'absolute', left: 0, right: 0, top: 0, height: '55%' },
}));
