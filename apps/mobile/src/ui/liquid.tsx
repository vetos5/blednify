import { useSyncExternalStore, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { makeStyles } from './theme';

/**
 * Apple's Liquid Glass for the web app on iPhone/iPad Safari (see `ChromeSurface`), matched to a native SwiftUI tab bar on
 * iOS 27. It reads as a lens because its edge and its middle differ: the middle is blurred, a narrow band along the edge
 * stays nearly sharp and a little brighter. Over both lie an even neutral fill and thin lines of light. What a page can't have
 * is the bending at the edge: Safari drops a `backdrop-filter` with an SVG filter in it, and an SVG filter on the page itself
 * skips whatever scrolls. Web only.
 *
 * Layers, all siblings (a nested `backdrop-filter` fails in Safari):
 *   shadow -> [edge band] -> [blurred middle] -> [fill + rim] -> content.
 */

const MIDDLE_DARK = 'blur(9px) saturate(190%) brightness(0.88)';
const MIDDLE_LIGHT = 'blur(9px) saturate(180%)';
const EDGE_DARK = 'blur(1.2px) saturate(200%) brightness(1.2)';
const EDGE_LIGHT = 'blur(1.2px) saturate(180%) brightness(1.08)';
/** The selection bar's frost: text sits right on it. */
const BLUR_BAR_DARK = 'blur(22px) saturate(180%) brightness(0.74)';
const BLUR_BAR_LIGHT = 'blur(22px) saturate(180%) brightness(1.06)';

/** `prefers-reduced-transparency: reduce`, live. Without it the browser doesn't tell, so glass stays. */
function subscribeTransparency(onChange: () => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const query = window.matchMedia('(prefers-reduced-transparency: reduce)');
  query.addEventListener?.('change', onChange);
  return () => query.removeEventListener?.('change', onChange);
}
const transparencyReduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-transparency: reduce)').matches === true;

/** A browser that can't blur what is behind gets the opaque fallback too, like a user who asked for less transparency. */
const canBlur =
  typeof CSS === 'undefined' || typeof CSS.supports !== 'function' || CSS.supports('backdrop-filter', 'blur(1px)') || CSS.supports('-webkit-backdrop-filter', 'blur(1px)');

/** Whether Liquid Glass has to give way to an opaque surface (reduced transparency, or no backdrop-filter). */
function useOpaqueGlass(): boolean {
  return useSyncExternalStore(subscribeTransparency, transparencyReduced, () => false) || !canBlur;
}

const backdrop = (filter: string) => ({ backdropFilter: filter, WebkitBackdropFilter: filter }) as ViewStyle;

/** Width of the edge band, and how softly it gives way to the blurred middle. */
const EDGE = 9;
const EDGE_SOFT = 2.5;

/**
 * The pill's middle, or its edge band: what is left around it. `radius` has to be the pill's real rounding (half its height):
 * SVG clamps an oversized `rx` and `ry` separately, which turns a wide pill into an ellipse.
 */
function zoneMask(zone: 'middle' | 'edge', radius: number): ViewStyle {
  const middle =
    `<rect x="${EDGE / 2}" y="${EDGE / 2}" rx="${Math.max(0, radius - EDGE / 2)}" fill="${zone === 'edge' ? '#000' : '#fff'}" filter="url(#b)" ` +
    `style="width:calc(100% - ${EDGE}px);height:calc(100% - ${EDGE}px)"/>`;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%"><defs>` +
    `<filter id="b" x="-10%" y="-30%" width="120%" height="160%"><feGaussianBlur stdDeviation="${EDGE_SOFT}"/></filter>` +
    `<mask id="m"><rect width="100%" height="100%" fill="#fff"/>${middle}</mask></defs>` +
    `${zone === 'edge' ? '<rect width="100%" height="100%" fill="#fff" mask="url(#m)"/>' : middle}</svg>`;
  const image = `url("data:image/svg+xml,${encodeURIComponent(svg).replace(/[()']/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}")`;
  return { maskImage: image, WebkitMaskImage: image } as ViewStyle;
}

/** Both masks of a rounding, built once: the pills come in a handful of heights. */
const masks = new Map<number, { middle: ViewStyle; edge: ViewStyle }>();
function zoneMasks(radius: number) {
  let zones = masks.get(radius);
  if (!zones) masks.set(radius, (zones = { middle: zoneMask('middle', radius), edge: zoneMask('edge', radius) }));
  return zones;
}

/**
 * The material of a Liquid Glass pill (`radius` = its rounding) or, as `bar`, of a full-width bar along the top of the
 * screen: square, no shadow or rim, a hairline under it and a denser fill, because text sits right on it.
 */
export function LiquidSurface({ radius, style, bar, children }: { radius: number; style?: StyleProp<ViewStyle>; bar?: boolean; children: ReactNode }) {
  const styles = useStyles();
  const opaque = useOpaqueGlass();
  const round = { borderRadius: radius };
  const zones = zoneMasks(radius);
  const fill = opaque ? (bar ? styles.opaqueBar : styles.opaque) : bar ? styles.glassBar : styles.glass;
  return (
    <View style={[bar ? null : styles.shadow, round, style]}>
      {bar || opaque ? null : (
        <>
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, round, styles.edge, zones.edge]} />
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, round, styles.middle, zones.middle]} />
        </>
      )}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, round, fill]} />
      {children}
    </View>
  );
}

/** Droplet under the active tab: a darker patch of the same glass, without an edge of its own. */
export const useLiquidIndicator = makeStyles((colors) => ({
  droplet: { backgroundColor: colors.isLight ? 'rgba(0,0,0,0.10)' : 'rgba(0,0,0,0.42)' },
}));

const useStyles = makeStyles((colors) => ({
  // Text inherits this soft halo (CSS `text-shadow` inherits), which keeps it legible over bright artwork the way Apple's
  // glass deepens its shadow under text. Tight, because one-line texts clip their overflow at their own box.
  shadow: {
    textShadow: colors.isLight ? '0 1px 3px rgba(255,255,255,0.5)' : '0 1px 3px rgba(0,0,0,0.4)',
    boxShadow: colors.isLight
      ? '0 8px 28px rgba(0,0,0,0.14), 0 2px 6px rgba(0,0,0,0.07), 0 0 0 0.5px rgba(0,0,0,0.09)'
      : '0 10px 32px rgba(0,0,0,0.34), 0 2px 8px rgba(0,0,0,0.20)',
  },
  edge: backdrop(colors.isLight ? EDGE_LIGHT : EDGE_DARK),
  middle: backdrop(colors.isLight ? MIDDLE_LIGHT : MIDDLE_DARK),
  glassBar: {
    ...backdrop(colors.isLight ? BLUR_BAR_LIGHT : BLUR_BAR_DARK),
    backgroundColor: colors.isLight ? 'rgba(255,255,255,0.55)' : 'rgba(24,24,30,0.50)',
    boxShadow: colors.isLight ? 'inset 0 -1px 0 rgba(0,0,0,0.08)' : 'inset 0 -1px 0 rgba(255,255,255,0.12)',
  },
  opaque: {
    backgroundColor: colors.surface2,
    boxShadow: colors.isLight ? 'inset 0 0 0 1px rgba(0,0,0,0.10)' : 'inset 0 0 0 1px rgba(255,255,255,0.14)',
  },
  opaqueBar: { backgroundColor: colors.surface, boxShadow: `inset 0 -1px 0 ${colors.border}` },
  // The rim: a hairline of light, strongest along the top, with a faint glow inside it.
  glass: {
    backgroundColor: colors.isLight ? 'rgba(255,255,255,0.48)' : 'rgba(86,86,88,0.42)',
    boxShadow: colors.isLight
      ? 'inset 0 0 0 0.5px rgba(0,0,0,0.12), inset 0 1px 1.5px rgba(255,255,255,0.7), inset 0 -1px 1.5px rgba(255,255,255,0.4)'
      : 'inset 0 0.6px 0.3px rgba(255,255,255,0.42), inset 0 -0.6px 0.3px rgba(255,255,255,0.24), inset 0 0 0 0.5px rgba(255,255,255,0.10), inset 0 2px 5px -1px rgba(255,255,255,0.18), inset 0 -2px 5px -1px rgba(255,255,255,0.10)',
  },
}));
