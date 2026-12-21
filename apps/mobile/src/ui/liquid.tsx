import { useSyncExternalStore, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { makeStyles } from './theme';

/**
 * Apple's Liquid Glass for the web app on iPhone/iPad Safari (see `ChromeSurface`). Safari has no SVG refraction for
 * `backdrop-filter`, so the lens is faked with what it does have: a light blur that keeps colour and luminosity of what
 * is behind (saturated, a touch dimmed in dark themes so white text stays readable over white artwork), a much clearer fill
 * than the Android glass, a bright 1 px gradient rim, an inner glow along the edge, and a soft drop shadow. Web only.
 *
 * Layers, all siblings (a nested `backdrop-filter` fails in Safari, so exactly one element per surface blurs):
 *   shadow -> [blur + fill + inner highlights] -> [lens: top sheen and edge glow] -> [rim] -> content.
 */

const BLUR_DARK = 'blur(22px) saturate(180%) brightness(0.74)';
const BLUR_LIGHT = 'blur(22px) saturate(180%) brightness(1.06)';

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
export function useOpaqueGlass(): boolean {
  return useSyncExternalStore(subscribeTransparency, transparencyReduced, () => false) || !canBlur;
}

const backdrop = (filter: string) => ({ backdropFilter: filter, WebkitBackdropFilter: filter }) as ViewStyle;
const css = (o: Record<string, string>) => o as unknown as ViewStyle;

const RIM_MASK = css({
  WebkitMask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
  WebkitMaskComposite: 'xor',
  mask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
  maskComposite: 'exclude',
});

const rimGradient = (a: number, b: number) =>
  css({ backgroundImage: `linear-gradient(135deg, rgba(255,255,255,${a}) 0%, rgba(255,255,255,${a * 0.18}) 30%, rgba(255,255,255,0) 52%, rgba(255,255,255,${b * 0.2}) 72%, rgba(255,255,255,${b}) 100%)` });

const lensGradient = (sheen: number, edge: number) =>
  css({
    backgroundImage: `linear-gradient(180deg, rgba(255,255,255,${sheen}) 0%, rgba(255,255,255,0) 46%), radial-gradient(ellipse closest-side, rgba(255,255,255,0) 70%, rgba(255,255,255,${edge}) 100%)`,
  });

/**
 * The material of a Liquid Glass pill (`radius` = its rounding) or, as `bar`, of a full-width bar along the top of the
 * screen: square, no shadow or rim, a hairline under it and a denser fill, because text sits right on it.
 */
export function LiquidSurface({ radius, style, bar, children }: { radius: number; style?: StyleProp<ViewStyle>; bar?: boolean; children: ReactNode }) {
  const styles = useStyles();
  const opaque = useOpaqueGlass();
  const round = { borderRadius: radius };
  const fill = opaque ? (bar ? styles.opaqueBar : styles.opaque) : bar ? styles.glassBar : styles.glass;
  return (
    <View style={[bar ? null : styles.shadow, round, style]}>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, round, fill]} />
      {bar || opaque ? null : (
        <>
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, round, styles.lens]} />
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, round, styles.rim]} />
        </>
      )}
      {children}
    </View>
  );
}

/** The soft haze behind the pills (see `GlassBand`): lighter than the Android band, so the page still reads through the glass. */
export const useLiquidBand = makeStyles((colors) => ({
  band: { ...backdrop('blur(12px)'), backgroundColor: colors.isLight ? 'rgba(245,245,247,0.20)' : 'rgba(10,10,12,0.22)' },
}));

/** Droplet under the active tab: a brighter glass capsule inside the bar (no blur of its own: one per surface). */
export const useLiquidIndicator = makeStyles((colors) => ({
  droplet: {
    // Light themes: the droplet is a slightly deeper, greyer glass than the bar (white on white would vanish).
    backgroundColor: colors.isLight ? 'rgba(90,90,110,0.13)' : 'rgba(255,255,255,0.17)',
    boxShadow: colors.isLight
      ? '0 1px 6px rgba(0,0,0,0.08), 0 0 0 0.5px rgba(0,0,0,0.06), inset 0 1.5px 0 rgba(255,255,255,0.9), inset 0 -1px 0 rgba(255,255,255,0.35), inset 0 0 12px rgba(255,255,255,0.28)'
      : '0 2px 10px rgba(0,0,0,0.28), inset 0 1.5px 0 rgba(255,255,255,0.34), inset 0 -1px 0 rgba(255,255,255,0.10), inset 0 0 0 1px rgba(255,255,255,0.08), inset 0 0 14px rgba(255,255,255,0.10)',
  },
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
  glass: {
    ...backdrop(colors.isLight ? BLUR_LIGHT : BLUR_DARK),
    backgroundColor: colors.isLight ? 'rgba(255,255,255,0.14)' : 'rgba(28,28,34,0.34)',
    boxShadow: colors.isLight
      ? 'inset 0 1.5px 0 rgba(255,255,255,0.85), inset 0 -1px 0 rgba(255,255,255,0.35), inset 0 0 0 1px rgba(255,255,255,0.30), inset 0 0 22px rgba(255,255,255,0.14), inset 0 -10px 16px -10px rgba(0,0,0,0.07)'
      : 'inset 0 1.5px 0 rgba(255,255,255,0.32), inset 0 -1px 0 rgba(255,255,255,0.10), inset 0 0 0 1px rgba(255,255,255,0.07), inset 0 0 22px rgba(255,255,255,0.07)',
  },
  glassBar: {
    ...backdrop(colors.isLight ? BLUR_LIGHT : BLUR_DARK),
    backgroundColor: colors.isLight ? 'rgba(255,255,255,0.55)' : 'rgba(24,24,30,0.50)',
    boxShadow: colors.isLight ? 'inset 0 -1px 0 rgba(0,0,0,0.08)' : 'inset 0 -1px 0 rgba(255,255,255,0.12)',
  },
  opaque: {
    backgroundColor: colors.surface2,
    boxShadow: colors.isLight ? 'inset 0 0 0 1px rgba(0,0,0,0.10)' : 'inset 0 0 0 1px rgba(255,255,255,0.14)',
  },
  opaqueBar: { backgroundColor: colors.surface, boxShadow: `inset 0 -1px 0 ${colors.border}` },
  lens: lensGradient(colors.isLight ? 0.32 : 0.11, colors.isLight ? 0.2 : 0.10),
  rim: { padding: 1, ...rimGradient(colors.isLight ? 0.95 : 0.55, colors.isLight ? 0.7 : 0.30), ...RIM_MASK },
}));
