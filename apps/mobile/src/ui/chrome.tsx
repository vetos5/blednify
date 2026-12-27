import { BlurTargetView, BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { createContext, useContext, useRef, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore } from 'zustand';

import { useLite, useNavStyle, usePlayer, type NavStyle } from '@/core';

import { useOwnSideInsets } from './components/PageFrame';
import { useIsWide, useScreenShape } from './layout';
import { CHROME_GAP, chromeInset, dockBottom, navStyleShown, pillGeometryFor, selectionInset, type ChromeLook, type PillGeometry } from './chrome-geometry';
import { movingList } from './scroll-glass';
import { minimizeStore } from './chrome-minimize';
import { LiquidSurface } from './liquid';
import { isIosWeb } from './platform';
import { isTv } from './tv/tv';
import { useIsSelecting } from './selection';
import { gradientFill, isLcd, makeStyles, metalOf, SILVER_EDGE_WIDTH, space, useColors, withAlpha } from './theme';

export { CHROME_GAP, type ChromeLook, type PillGeometry };

/**
 * Bottom chrome of the phone layout: the tab navigation and the mini player.
 *
 * - `classic`: a docked bar in the layout flow; content ends above it.
 * - `floating`: pills floating over the content, which scrolls underneath.
 * - `deck`: docked like Classic, drawn as a hardware player (see components/Deck.tsx).
 * - `expressive`: slimmer translucent pills in One UI 8.5 / Material 3 Expressive proportions, blurring what is behind
 *   them. Like Apple's bars, only the pills blur: the page stays sharp in the gaps around them.
 *
 * The wide layout has a sidebar and a player bar instead, so it always reports `classic`.
 */
export function useChromeStyle(): NavStyle {
  const style = navStyleShown(useNavStyle(), useLite());
  return useIsWide() || isTv ? 'classic' : style;
}

/**
 * `useChromeStyle`, with Expressive told apart as `liquid` on iPhone/iPad web: the same setting renders Apple's Liquid Glass
 * there (see liquid.tsx), with Apple's proportions. Every other platform and style reports its own style.
 */
export function useChromeLook(): ChromeLook {
  const style = useChromeStyle();
  return style === 'expressive' && isIosWeb ? 'liquid' : style;
}

/** The navigation and the mini player share one row (turned phones, tablets). */
export function useChromeRow(): boolean {
  return useScreenShape().row;
}

/** Liquid Glass's tab bar is folded into its active tab's button (see chrome-minimize.ts); never on other looks. */
export function useChromeMinimized(): boolean {
  const liquid = useChromeLook() === 'liquid';
  // In one row it is already beside the mini player.
  const row = useChromeRow();
  return useStore(minimizeStore, (s) => s.minimized) && liquid && !row;
}

export function usePillGeometry(): PillGeometry {
  return pillGeometryFor(useChromeLook(), useChromeRow());
}

/** Styles whose pills are translucent and blur the content behind them. */
function blursBehind(style: ChromeLook): boolean {
  return style === 'expressive' || style === 'liquid';
}

/** Whether the pills are glass right now (never with "Fewer effects", see `navStyleShown`). */
export function useGlassPills(): boolean {
  return blursBehind(useChromeLook());
}

/** Height over which rows fade out above the floating pills, and how far they fade. */
const DOCK_FADE = space.xxl;
const SCRIM = 0.9;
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
  const row = useChromeRow();
  return chromeInset(chrome, kind, insets.bottom, hasTrack, row) + useSelectionInset(kind);
}

/** A song is loaded and the mini player shows: it gives way to the selection bar while songs are being selected. */
export function useShowsMini(): boolean {
  const hasTrack = usePlayer((s) => s.current !== null);
  const selecting = useIsSelecting();
  return hasTrack && !selecting && !isTv;
}

/** What a list pads further while the selection bar is up (see `selectionInset`); 0 otherwise. */
export function useSelectionInset(kind: 'tabs' | 'detail'): number {
  const chrome = useChromeLook();
  const insets = useSafeAreaInsets();
  const wide = useIsWide();
  const selecting = useIsSelecting();
  const row = useChromeRow();
  return selecting ? selectionInset(chrome, kind, insets.bottom, wide, row) : 0;
}

/** Browsers blur what is painted behind the element. */
const WEB_BLUR = { backdropFilter: 'blur(20px) saturate(170%)' } as ViewStyle;

/** The selection bar's frost: heavy, so the screen's header behind it is a soft wash and not blurred shapes. */
const WEB_BLUR_BAR = { backdropFilter: 'blur(40px) saturate(150%)' } as ViewStyle;
/** Android: radius = intensity / reduction factor (3), on a downscaled copy; the pills use 16 / 2. */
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
  const glass = useGlassPills();
  const target = useRef<ComponentRef<typeof View>>(null);
  const blurs = NATIVE_BLUR && glass;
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
 * pill down they stop at the dock, so a tap that misses a pill doesn't start a song in the narrow gap beside it.
 */
export function ChromeDock({ children }: { children: ReactNode }) {
  const styles = useStyles();
  const colors = useColors();
  const chrome = useChromeLook();
  const lite = useLite();
  const g = usePillGeometry();
  const insets = useSafeAreaInsets();
  const sides = useOwnSideInsets();
  const row = useChromeRow();
  return (
    <View
      pointerEvents="box-none"
      style={[styles.dock, { paddingLeft: g.margin + sides.left, paddingRight: g.margin + sides.right, paddingBottom: dockBottom(g, insets.bottom) }, row && styles.dockRow]}>
      {chrome === 'floating' && !lite ? (
        // Opaque pills over moving rows: the rows fade out as they pass behind. Glass wants them visible.
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <LinearGradient colors={[withAlpha(colors.bg, 0), withAlpha(colors.bg, SCRIM)]} style={styles.fade} />
          <View style={styles.scrim} />
        </View>
      ) : null}
      {chrome === 'classic' ? null : <View style={styles.touchStop} />}
      {children}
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
  const glass = useGlassPills();
  return <BlurTargetContext.Provider value={NATIVE_BLUR && glass ? target : null}>{children}</BlurTargetContext.Provider>;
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
  const lite = useLite();
  const glass = useGlassPills();
  const target = useContext(BlurTargetContext);
  const suspendBlur = useStore(movingList, (moving) => NATIVE_BLUR && glass && moving);
  if (chrome === 'liquid') return <LiquidSurface radius={radius} style={style} bar={bar}>{children}</LiquidSurface>;
  if (!glass) return <View style={[bar ? styles.solidBar : styles.solid, !bar && !lite && styles.solidShadow, { borderRadius: radius }, style]}>{children}</View>;
  const round = { borderRadius: radius };
  // The shadow and the clip live on different views. Android's blur draws the whole blurred screen and
  // relies on the clip to cut it to the pill; on the view that also casts the shadow, that clip leaked
  // a band of blur under the pill, over its own shadow.
  // A surface inside the content Android blurs casts no shadow: on Android a box-shadow is a RenderEffect, and one
  // inside the blur target is redrawn in every blur pass (the emulator's GPU crashed on it).
  return (
    <View style={[bar || (inContent && NATIVE_BLUR) ? null : styles.glass, round, style]}>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.clip, round]}>
        {suspendBlur ? (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: withAlpha(bar ? colors.surface : colors.surface2, 0.91) }]} />
        ) : NATIVE_BLUR ? (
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
          <View style={[StyleSheet.absoluteFill, bar ? WEB_BLUR_BAR : WEB_BLUR]} />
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

export const QUIET_ALPHA = 0.74;

/**
 * Quiet text on the navigation's surfaces (other chips, captions). The secondary grey gets lost over bright artwork
 * seen through glass, so there it is the text colour, slightly see-through.
 */
export function useQuietOnChrome(): string {
  const colors = useColors();
  const chrome = useChromeLook();
  // Liquid Glass is lighter over bright artwork, and Apple barely dims there: the droplet marks the selection.
  return blursBehind(chrome) ? withAlpha(colors.text, chrome === 'liquid' ? 0.88 : QUIET_ALPHA) : colors.textSecondary;
}

/**
 * What the content's own surfaces (tiles, cards, chips, buttons) wear in the Silver theme: plates of metal, and dark cells
 * on its LCD panels. Null in every other theme, so callers can spread it after their own surface style. Glass is for the
 * navigation only.
 */
export function useSurfaceFinish(): ViewStyle | null {
  const styles = useStyles();
  const colors = useColors();
  return colors.silver ? styles.surfaceMetal : isLcd(colors) ? styles.surfaceLcd : null;
}

const useStyles = makeStyles((colors) => ({
  fill: { flex: 1 },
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
  // Reversed: the mini player comes first in the tree, above the navigation in the column and right of it in the row.
  dockRow: { flexDirection: 'row-reverse', justifyContent: 'center' },
  fade: { height: DOCK_FADE },
  // Gesture handler (the rows' pressables) lets a touch through a view with no background, so the touch stop has a
  // background nobody can see: core RN alone would stop at any view.
  // Starts at the first pill's top edge (the dock's top padding is DOCK_FADE) and runs to the screen's bottom.
  touchStop: { position: 'absolute', left: 0, right: 0, bottom: 0, top: DOCK_FADE, backgroundColor: 'rgba(0,0,0,0.004)' },
  scrim: { flex: 1, backgroundColor: withAlpha(colors.bg, SCRIM) },
  solid: {
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  solidShadow: { boxShadow: colors.isLight ? '0 6px 20px rgba(0,0,0,0.14)' : '0 8px 24px rgba(0,0,0,0.45)' },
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
