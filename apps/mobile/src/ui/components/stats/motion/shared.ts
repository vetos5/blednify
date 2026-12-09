import { useEffect } from 'react';
import { Platform, StyleSheet, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { cancelAnimation, Easing, useSharedValue, withDelay, withTiming, type SharedValue } from 'react-native-reanimated';

/**
 * `filter: blur()` only renders on web (CSS) and on Android 12+ (RenderEffect). RN ignores it on older Android, but the
 * style isn't even sent there so nothing pays for a no-op filter every frame.
 */
export const CAN_BLUR = Platform.OS === 'web' || (Platform.OS === 'android' && typeof Platform.Version === 'number' && Platform.Version >= 31);

// ---------------------------------------------------------------------------------------------
// Worklet easing (plain maths: callable from any useAnimatedStyle on both platforms)

export function clamp01(x: number): number {
  'worklet';
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

/** Progress 0..1 of a segment that starts at `start` ms and lasts `dur` ms on a ms timeline. */
export function seg(t: number, start: number, dur: number): number {
  'worklet';
  return dur <= 0 ? (t >= start ? 1 : 0) : clamp01((t - start) / dur);
}

export function outCubic(x: number): number {
  'worklet';
  const u = 1 - x;
  return 1 - u * u * u;
}

export function outQuart(x: number): number {
  'worklet';
  const u = 1 - x;
  return 1 - u * u * u * u;
}

export function inOutCubic(x: number): number {
  'worklet';
  if (x < 0.5) return 4 * x * x * x;
  const u = -2 * x + 2;
  return 1 - (u * u * u) / 2;
}

export function lerp(a: number, b: number, x: number): number {
  'worklet';
  return a + (b - a) * x;
}

/**
 * A ms clock for one entrance: 0 until `delay`, then runs linearly to `total`. Restarts when total/delay change,
 * cancelled on unmount (and between StrictMode's double effects). Each animated child derives its own segment from it,
 * so a whole staggered group costs one running animation.
 */
export function useTimeline(total: number, delay = 0): SharedValue<number> {
  const t = useSharedValue(0);
  useEffect(() => {
    t.set(0);
    t.set(withDelay(Math.max(0, delay), withTiming(total, { duration: Math.max(1, total), easing: Easing.linear })));
    return () => cancelAnimation(t);
  }, [t, total, delay]);
  return t;
}

// ---------------------------------------------------------------------------------------------
// Text style helpers

const BODY_SIZE = 15;

/**
 * Font size and an explicit line height for a text style. The app's Text applies the body variant (15/20) under the
 * caller's style, so a style with only a big fontSize would keep the 20 px line and clip: always pass `lineHeight` on.
 */
export function textMetrics(style: StyleProp<TextStyle>): { fontSize: number; lineHeight: number; align: TextStyle['textAlign'] } {
  const flat = (StyleSheet.flatten(style) ?? {}) as TextStyle;
  const fontSize = typeof flat.fontSize === 'number' ? flat.fontSize : BODY_SIZE;
  const lineHeight = typeof flat.lineHeight === 'number' ? flat.lineHeight : Math.round(fontSize * 1.2);
  return { fontSize, lineHeight, align: flat.textAlign };
}

const BOX_KEYS = new Set([
  'margin',
  'marginTop',
  'marginBottom',
  'marginLeft',
  'marginRight',
  'marginHorizontal',
  'marginVertical',
  'marginStart',
  'marginEnd',
  'padding',
  'paddingTop',
  'paddingBottom',
  'paddingLeft',
  'paddingRight',
  'paddingHorizontal',
  'paddingVertical',
  'paddingStart',
  'paddingEnd',
  'width',
  'minWidth',
  'maxWidth',
  'height',
  'minHeight',
  'maxHeight',
  'alignSelf',
  'flex',
  'flexGrow',
  'flexShrink',
  'flexBasis',
  'position',
  'top',
  'bottom',
  'left',
  'right',
  'zIndex',
  'opacity',
  'transform',
]);

/**
 * Splits a text style for components that draw one text per word / character: box props (margins, size, position)
 * go on the wrapping row, the rest (font, color, shadow) on every piece. textAlign becomes the row's justification.
 */
export function splitTextStyle(style: StyleProp<TextStyle>): { box: ViewStyle; text: TextStyle } {
  const flat = (StyleSheet.flatten(style) ?? {}) as Record<string, unknown>;
  const box: Record<string, unknown> = {};
  const text: Record<string, unknown> = {};
  for (const k of Object.keys(flat)) {
    if (BOX_KEYS.has(k)) box[k] = flat[k];
    else if (k !== 'textAlign') text[k] = flat[k];
  }
  return { box: box as ViewStyle, text: text as TextStyle };
}

export function justifyFor(align: TextStyle['textAlign']): ViewStyle['justifyContent'] {
  return align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start';
}

// ---------------------------------------------------------------------------------------------
// Seeded randomness (deterministic layouts: same covers, same mosaic)

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** mulberry32 */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
