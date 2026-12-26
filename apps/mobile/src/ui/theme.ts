import { DarkTheme, DefaultTheme, type Theme } from 'expo-router';
import { createContext, createElement, useContext, type ReactNode } from 'react';
import { Platform, StyleSheet, type TextStyle, type ViewStyle } from 'react-native';
import { useStore } from 'zustand';
import { TV_ROW_HEIGHT, TV_TYPE_SCALE } from './tv/tv-pure';

import { themeStore, type ThemePref } from '@/core';
import { USER_THEME_PREFIX, type Backdrop } from '@/core/theme-pref';

/**
 * A straight gradient fill as a style (top to bottom, or at `angle`): drawn by the view itself on web and native, so a
 * metal surface costs no extra view. It takes the place of a `backgroundColor` spread before it: painting both under
 * every metal surface showed up in the frame time.
 */
export function gradientFill(stops: readonly string[], angle = 180): ViewStyle {
  return { backgroundColor: 'transparent', backgroundImage: `linear-gradient(${angle}deg, ${stops.join(', ')})` } as ViewStyle;
}

/** Only moving sheets/cover art opt into a compositor layer; native styles stay unchanged. */
export const webLayer: ViewStyle = Platform.OS === 'web' ? ({ willChange: 'transform' } as ViewStyle) : {};

// ---------------------------------------------------------------------------------------------
// Palette

export type { Backdrop };

export type Palette = {
  bg: string;
  surface: string;
  surface2: string;
  surface3: string;
  border: string;
  borderStrong: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  accent: string;
  accentPressed: string;
  accentDeep: string;
  accentSoft: string;
  /** Text / icons drawn on top of `accent`: white or near-black, whichever contrasts more. */
  onAccent: string;
  /** The accent for text and small glyphs on `bg`: nudged towards the ink until it reads at 4.5:1. */
  accentText: string;
  danger: string;
  success: string;
  /** Caution highlight (e.g. low-quality audio): amber, readable on the background. */
  warning: string;
  scrim: string;
  /** Pressed-row highlight, Android ripple, and unfilled progress track (ink at low alpha). */
  pressed: string;
  ripple: string;
  track: string;
  white: string;
  black: string;
  isLight: boolean;
  /** Decoration drawn behind screen content (see components/Backdrop). */
  backdrop: Backdrop;
  /**
   * The hardware look of Silver 2000s and its dark twin Graphite 2000s: metal surfaces and frames (`metalOf`), lists on an
   * LCD panel (`LcdScope`), a metal player.
   */
  silver: boolean;
  /** Which metal: of the look itself, and on its LCD panels of the frame they are set in. Null in every other look. */
  metal: 'silver' | 'graphite' | null;
  /** The metal looks' picked LCD color (`#RRGGBB`); null is their own blue. */
  backlight: string | null;
  /** The inside of an LCD panel. */
  lcd: boolean;
};

/** A preset is a background + accent; everything else is derived so custom colors stay coherent. */
export type ThemePreset = {
  id: string;
  name: string;
  bg: string;
  accent: string;
  backdrop?: Backdrop;
  /** Hand-tuned overrides on top of the derived palette. */
  overrides?: Partial<Palette>;
};

export const THEME_PRESETS: readonly ThemePreset[] = [
  {
    id: 'blednify',
    name: 'Blednify',
    bg: '#0A0A0C',
    accent: '#DC3135',
    overrides: { surface: '#141418', surface2: '#1C1C22', surface3: '#26262E', accentDeep: '#7A1517' },
  },
  // The mascot's colours: her hair for the accent.
  { id: 'bled', name: 'Bled', bg: '#14101C', accent: '#F27DA0' },
  {
    id: 'night',
    name: 'Stars at night',
    bg: '#1A0038',
    accent: '#A9C1FF',
    backdrop: 'night',
    overrides: {
      surface: '#0A1A4C',
      surface2: '#0E2260',
      surface3: '#16307A',
      border: 'rgba(169,193,255,0.12)',
      borderStrong: 'rgba(169,193,255,0.22)',
      textSecondary: '#AAB5E2',
      textTertiary: '#7482B8',
      accentDeep: '#2B3F9E',
    },
  },
  { id: 'oled', name: 'OLED black', bg: '#000000', accent: '#DC3135' },
  { id: 'ocean', name: 'Deep ocean', bg: '#06111C', accent: '#38BDF8', backdrop: 'glow' },
  { id: 'light', name: 'Daylight', bg: '#F5F5F7', accent: '#DC3135' },
  // A desktop player of the early 2000s: brushed silver, navy title bars, blue LCDs (see LCD_PALETTE).
  {
    id: 'silver',
    name: 'Silver 2000s',
    bg: '#D8DBE2',
    accent: '#2450A6',
    backdrop: 'metal',
    overrides: {
      silver: true,
      metal: 'silver',
      surface: '#F1F2F5',
      surface2: '#D3D7DF',
      surface3: '#C6CBD5',
      border: 'rgba(16,24,44,0.16)',
      borderStrong: 'rgba(16,24,44,0.34)',
      text: '#141A28',
      textSecondary: '#3F485A',
      textTertiary: '#4C5568',
      accentDeep: '#08225C',
      danger: '#A8161B',
      success: '#0F6338',
      warning: '#7A4604',
    },
  },
  // The same player in gunmetal, its LCDs turned down for the night (see NIGHT_LCD_PALETTE).
  {
    id: 'graphite',
    name: 'Graphite 2000s',
    bg: '#20232A',
    accent: '#3D6FD0',
    backdrop: 'metal',
    overrides: {
      silver: true,
      metal: 'graphite',
      surface: '#2B2F38',
      surface2: '#393E49',
      surface3: '#414651',
      border: 'rgba(226,234,250,0.12)',
      borderStrong: 'rgba(226,234,250,0.24)',
      text: '#EEF1F7',
      textSecondary: '#C3CAD8',
      textTertiary: '#B4BBCA',
      accentDeep: '#143A85',
      danger: '#FFA3A6',
      success: '#6FE3A1',
      warning: '#F7C766',
    },
  },
];

/** Accent swatches offered in Appearance (any hex works). */
export const ACCENT_SWATCHES = [
  '#DC3135',
  '#FB923C',
  '#F5C451',
  '#A3E635',
  '#2EE6A6',
  '#22D3EE',
  '#38BDF8',
  '#6366F1',
  '#A78BFA',
  '#F472B6',
  '#F5F5F7',
] as const;

/** Background swatches offered in Appearance. */
export const BACKGROUND_SWATCHES = [
  '#0A0A0C',
  '#000000',
  '#060A1A',
  '#05110E',
  '#0D0A16',
  '#120A06',
  '#1A1A1E',
  '#F5F5F7',
  '#FFF8EE',
] as const;

/** Spoken names of the swatches: a screen reader reads the label, and "#DC3135" means nothing aloud. */
export const SWATCH_NAMES: Readonly<Record<string, string>> = {
  '#DC3135': 'Red',
  '#FB923C': 'Orange',
  '#F5C451': 'Yellow',
  '#A3E635': 'Lime',
  '#2EE6A6': 'Mint',
  '#22D3EE': 'Cyan',
  '#38BDF8': 'Sky blue',
  '#6366F1': 'Indigo',
  '#A78BFA': 'Violet',
  '#F472B6': 'Pink',
  '#F5F5F7': 'White',
  '#0A0A0C': 'Near black',
  '#000000': 'Black',
  '#060A1A': 'Midnight blue',
  '#05110E': 'Deep green',
  '#0D0A16': 'Deep purple',
  '#120A06': 'Deep brown',
  '#1A1A1E': 'Graphite',
  '#FFF8EE': 'Warm white',
};

// --- Color math ----------------------------------------------------------------------------------

type RGB = [number, number, number];

export function parseHex(hex: string): RGB | null {
  const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(hex.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
}

/** `#RRGGBB` for valid input (3 or 6 digits, `#` optional), else null. */
export function normalizeHex(hex: string): string | null {
  const rgb = parseHex(hex);
  return rgb ? toHex(rgb) : null;
}

/** `#RRGGBB` + alpha -> `rgba(...)` (for fades built from palette colors). */
export function withAlpha(hex: string, alpha: number): string {
  const rgb = parseHex(hex);
  return rgb ? rgba(rgb, alpha) : hex;
}

/** `a` shifted toward `b` by `t` (0..1), as a hex color: an opaque stand-in for `b` laid at `t` over `a`. */
export function blend(a: string, b: string, t: number): string {
  const x = parseHex(a);
  const y = parseHex(b);
  return x && y ? toHex(mix(x, y, t)) : a;
}

const toHex = (c: RGB) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t) as RGB;
const rgba = (c: RGB, a: number) => `rgba(${c.map(Math.round).join(',')},${a})`;

function luminance([r, g, b]: RGB): number {
  const f = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrast(a: RGB, b: RGB): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** `mix(ink, bg, t)`, moved towards the ink until small text on `bg` reads at WCAG AA (4.5:1). */
function readableMix(ink: RGB, bg: RGB, t: number): RGB {
  let c = mix(ink, bg, t);
  while (t > 0 && contrast(c, bg) < AA) {
    t = Math.max(0, t - 0.02);
    c = mix(ink, bg, t);
  }
  return c;
}

/** WCAG AA for small text (4.5:1) plus a hair, so rounding the color to 8 bits per channel can't drop it below. */
const AA = 4.52;
const WHITE: RGB = [255, 255, 255];
const BLACK: RGB = [0, 0, 0];
const ON_ACCENT_DARK: RGB = [10, 10, 12];
const INK_ON_LIGHT: RGB = [17, 17, 20];
const INK_ON_DARK: RGB = [245, 245, 247];

/** `color`, mixed towards `ink` just enough for small text on every one of `grounds` to read at WCAG AA (4.5:1). */
function readableTint(color: RGB, ink: RGB, grounds: readonly RGB[]): RGB {
  const worst = (c: RGB) => Math.min(...grounds.map((g) => contrast(c, g)));
  let c = color;
  for (let t = 0.05; worst(c) < AA && t < 1.001; t += 0.05) c = mix(color, ink, Math.min(1, t)).map(Math.round) as RGB;
  return c;
}

/**
 * Accent text and meaningful accent glyphs sit on the background, on cards and sheets (surface, surface2) and on
 * accent-soft chips over a card; the tint must read on the worst of them, not just on `bg`.
 */
function accentTextFor(p: Pick<Palette, 'accent' | 'text' | 'bg' | 'surface' | 'surface2'>): string {
  const accent = parseHex(p.accent) ?? [229, 56, 59];
  const ink = parseHex(p.text) ?? WHITE;
  const surface = parseHex(p.surface) ?? accent;
  const grounds = [p.bg, p.surface, p.surface2].map((h) => parseHex(h)).filter((c): c is RGB => !!c);
  grounds.push(mix(surface, accent, 0.16));
  return toHex(readableTint(accent, ink, grounds));
}

/** Surfaces step towards the ink (lighter on dark themes, darker on light ones), tinted by the background. */
const stepSurface = (bg: RGB, isLight: boolean, t: number): RGB => (isLight ? mix(bg, BLACK, t) : mix(bg, WHITE, t));
const surfaceRgb = (bg: RGB, isLight: boolean): RGB => (isLight ? WHITE : stepSurface(bg, false, 0.05));
const surface2Rgb = (bg: RGB, isLight: boolean): RGB => stepSurface(bg, isLight, isLight ? 0.04 : 0.085);

/** Worst contrast of the body ink on the background, cards and sheets for a polarity. */
function textReach(bg: RGB, isLight: boolean): number {
  const ink = isLight ? INK_ON_LIGHT : INK_ON_DARK;
  return Math.min(contrast(ink, bg), contrast(ink, surfaceRgb(bg, isLight)), contrast(ink, surface2Rgb(bg, isLight)));
}

/**
 * Picks the ink polarity, and for a mid-tone background (where neither ink reaches 4.5:1 on cards) moves the
 * background itself, by as little as it takes, so any color the user picks keeps text readable.
 */
function settleBackground(bg: RGB): { bg: RGB; isLight: boolean } {
  // Whichever ink reads better on the background leads; mid-tones sit right at the crossover.
  const natural = contrast(bg, INK_ON_LIGHT) >= contrast(bg, INK_ON_DARK);
  for (let t = 0; t <= 0.5; t += 0.01) {
    for (const isLight of natural ? [true, false] : [false, true]) {
      const b = t === 0 ? bg : (mix(bg, isLight ? WHITE : BLACK, t).map(Math.round) as RGB);
      if (textReach(b, isLight) >= AA) return { bg: b, isLight };
    }
  }
  return { bg, isLight: natural };
}

function derivePalette(bgHex: string, accentHex: string, backdrop: Backdrop): Palette {
  const { bg, isLight } = settleBackground(parseHex(bgHex) ?? [10, 10, 12]);
  const accent = parseHex(accentHex) ?? [229, 56, 59];
  const ink: RGB = isLight ? INK_ON_LIGHT : INK_ON_DARK;
  const step = (t: number) => toHex(stepSurface(bg, isLight, t));
  const p: Palette = {
    bg: toHex(bg),
    surface: isLight ? '#FFFFFF' : step(0.05),
    surface2: step(isLight ? 0.04 : 0.085),
    surface3: step(isLight ? 0.08 : 0.13),
    border: rgba(isLight ? BLACK : WHITE, 0.08),
    borderStrong: rgba(isLight ? BLACK : WHITE, 0.14),
    text: toHex(ink),
    textSecondary: toHex(readableMix(ink, bg, 0.38)),
    textTertiary: toHex(readableMix(ink, bg, 0.6)),
    accent: toHex(accent),
    accentPressed: toHex(mix(accent, BLACK, 0.16)),
    accentDeep: toHex(mix(accent, BLACK, 0.5)),
    accentSoft: rgba(accent, 0.16),
    onAccent: contrast(accent, WHITE) >= contrast(accent, ON_ACCENT_DARK) ? '#FFFFFF' : toHex(ON_ACCENT_DARK),
    accentText: '', // set below, from the surfaces
    danger: isLight ? '#D92D32' : '#FF5A5F',
    success: isLight ? '#1E9E62' : '#3DD68C',
    warning: isLight ? '#A15C07' : '#F5B83D',
    scrim: isLight ? 'rgba(0,0,0,0.35)' : 'rgba(0,0,0,0.6)',
    pressed: rgba(ink, 0.05),
    ripple: rgba(ink, 0.07),
    track: rgba(ink, 0.16),
    white: '#FFFFFF',
    black: '#000000',
    isLight,
    backdrop,
    silver: false,
    metal: null,
    backlight: null,
    lcd: false,
  };
  return { ...p, accentText: accentTextFor(p) };
}

export function presetById(id: string): ThemePreset {
  return THEME_PRESETS.find((p) => p.id === id) ?? THEME_PRESETS[0];
}

/** The base look a preference starts from: one of the built-in presets, or one of the user's saved themes. */
export function resolvePreset(pref: ThemePref): ThemePreset {
  if (pref.preset.startsWith(USER_THEME_PREFIX)) {
    const t = pref.custom?.find((c) => c.id === pref.preset);
    if (t) return { id: t.id, name: t.name, bg: t.bg, accent: t.accent, backdrop: t.backdrop };
  }
  return presetById(pref.preset);
}

/** WCAG contrast ratio of two `#RRGGBB` colors (1 to 21); 1 when either is not valid. */
export function contrastRatio(a: string, b: string): number {
  const [x, y] = [parseHex(a), parseHex(b)];
  return x && y ? contrast(x, y) : 1;
}

/**
 * Notes on a picked background + accent. Text and the accent's own text color are always derived to read, so what is
 * left to tell the user is that a mid-tone background gets nudged, and that an accent very close to the background
 * makes buttons, progress bars and highlights vanish.
 */
export function themeWarnings(bgHex: string, accentHex: string): string[] {
  const bg = parseHex(bgHex);
  if (!bg) return [];
  const out: string[] = [];
  if (settleBackground(bg).bg !== bg) out.push('Mid-tone background: adjusted slightly so text stays readable. A darker or lighter one looks crisper.');
  if (contrastRatio(bgHex, accentHex) < 2.5) out.push('The accent is too close to the background; buttons and highlights will be hard to see.');
  return out;
}

/**
 * The metal preset a look is made of: itself, or for a saved theme the one whose background it kept. Backgrounds are what
 * tells them apart, so saved themes and share codes need no field for it.
 */
function metalPresetOf(preset: ThemePreset): ThemePreset | undefined {
  return THEME_PRESETS.find((p) => p.overrides?.silver && (p.id === preset.id || (preset.id.startsWith(USER_THEME_PREFIX) && p.bg === preset.bg)));
}

/**
 * A metal look lit in `color`: the metal stays, and its lit buttons run from a deeper shade up to the color. Their lettering
 * has to read on both ends, so the color gives way a little and a bright one, lettered in black, is only shaded slightly.
 */
function withBacklight(p: Palette, color: string): Palette {
  const white = p.onAccent === '#FFFFFF';
  const [ink, away] = [parseHex(p.onAccent) ?? WHITE, white ? BLACK : WHITE];
  const accent = readableTint(parseHex(color) ?? WHITE, away, [ink]);
  let deep = mix(accent, BLACK, 0.5);
  for (let t = 0.3; !white && t >= 0; t -= 0.05) {
    deep = mix(accent, BLACK, t);
    if (contrast(deep, ink) >= AA) break;
  }
  const lit = { ...p, backlight: color, accent: toHex(accent), accentPressed: toHex(mix(accent, BLACK, 0.16)), accentDeep: toHex(deep), accentSoft: rgba(accent, 0.16) };
  return { ...lit, accentText: accentTextFor(lit) };
}

export function paletteFor(pref: ThemePref): Palette {
  let preset = resolvePreset(pref);
  // #E5383B was the brand red before 2026-11-16; white on it was 4.2:1, so saved picks map to the darker red.
  const picked = pref.accent && normalizeHex(pref.accent);
  const accent = (picked && picked.toUpperCase() === '#E5383B' ? '#DC3135' : picked) || preset.accent;
  const bg = (pref.background && normalizeHex(pref.background)) || preset.bg;
  const base = derivePalette(bg, accent, pref.backdrop ?? preset.backdrop ?? 'none');
  const metal = metalPresetOf(preset);
  if (metal && bg === metal.bg && accent !== metal.accent) return withBacklight({ ...base, ...metal.overrides }, accent);
  if (metal && bg === metal.bg) preset = metal;
  // Hand-tuned values only apply while the preset's own colors are in use.
  if (!preset.overrides || accent !== preset.accent || bg !== preset.bg) return base;
  const merged = { ...base, ...preset.overrides };
  // Overridden surfaces change what the accent text must read on.
  return { ...merged, accentText: preset.overrides.accentText ?? accentTextFor(merged) };
}

// --- Hooks -----------------------------------------------------------------------------------------

const palettes = new WeakMap<ThemePref, Palette>();

/** Palette for a stored preference; one object per preference, so it is safe as a memo / cache key. */
function paletteOf(pref: ThemePref): Palette {
  let palette = palettes.get(pref);
  if (!palette) {
    palette = paletteFor(pref);
    palettes.set(pref, palette);
  }
  return palette;
}

/** The active palette outside React. */
export const getPalette = (): Palette => paletteOf(themeStore.getState());

const darkVariants = new WeakMap<Palette, Palette>();

type LcdGlass = Pick<Palette, 'bg' | 'surface' | 'surface2' | 'surface3' | 'accentDeep'>;

function lcdPalette(metal: Palette['metal'], glass: LcdGlass): Palette {
  const p: Palette = {
    ...derivePalette(glass.bg, '#8FC0FF', 'none'),
    ...glass,
    metal,
    lcd: true,
    border: 'rgba(219,231,255,0.14)',
    borderStrong: 'rgba(219,231,255,0.26)',
    text: '#EAF1FF',
    textSecondary: '#BFD0F5',
    textTertiary: '#AEC2EE',
    danger: '#FFB3B5',
    success: '#7DF0A8',
    warning: '#FFD27A',
  };
  return { ...p, accentText: accentTextFor(p) };
}

/** Silver's LCD: light blue text on a lit blue panel. Lists sit on it, and it is that theme's palette for immersive screens. */
export const LCD_PALETTE = lcdPalette('silver', { bg: '#1B3B7A', surface: '#21427F', surface2: '#14306A', surface3: '#2E5296', accentDeep: '#0A2A6B' });

/** Graphite's LCD: the same panel with its backlight turned down. */
export const NIGHT_LCD_PALETTE = lcdPalette('graphite', { bg: '#0E2147', surface: '#142B5A', surface2: '#0A1836', surface3: '#1D3A75', accentDeep: '#081C49' });

/** `color` shaded (or lifted, when it is too dark) to exactly as bright as white lettering at `ratio`:1 needs. */
export function shadeTo(color: string, ratio: number): string {
  const c = parseHex(color) ?? BLACK;
  const end = contrast(c, WHITE) < ratio ? BLACK : WHITE;
  let [lo, hi] = [0, 1];
  for (let i = 0; i < 12; i++) {
    const t = (lo + hi) / 2;
    if (contrast(mix(c, end, t), WHITE) < ratio === (end === BLACK)) lo = t;
    else hi = t;
  }
  return toHex(mix(c, end, (lo + hi) / 2));
}

/** How dark each part of an LCD palette is, as white's contrast on it: measured on the blue panels above. */
const GLASS = {
  silver: { bg: 10.9, surface: 9.8, surface2: 12.7, surface3: 7.7, accentDeep: 13.7 },
  graphite: { bg: 15.8, surface: 13.8, surface2: 17.4, surface3: 11, accentDeep: 16.4 },
} as const;

/** The LCD of a metal look whose backlight was picked: the same panel in that color, with lettering tinted to match. */
function litLcdPalette(metal: 'silver' | 'graphite', color: string): Palette {
  const g = GLASS[metal];
  const glass = {
    bg: shadeTo(color, g.bg),
    surface: shadeTo(color, g.surface),
    surface2: shadeTo(color, g.surface2),
    surface3: shadeTo(color, g.surface3),
    accentDeep: shadeTo(color, g.accentDeep),
  };
  const grounds = [glass.bg, glass.surface, glass.surface2].map((h) => parseHex(h) ?? BLACK);
  const ink = (t: number) => toHex(readableTint(parseHex(blend(color, '#FFFFFF', t)) ?? WHITE, WHITE, grounds));
  const { accentPressed, accentSoft, onAccent } = derivePalette(glass.bg, ink(0.1), 'none');
  const p = { ...lcdPalette(metal, glass), backlight: color, accent: ink(0.1), accentPressed, accentSoft, onAccent, text: ink(0.88), textSecondary: ink(0.68), textTertiary: ink(0.6) };
  return { ...p, accentText: accentTextFor(p) };
}

/** Whether `p` is the inside of an LCD panel. */
export const isLcd = (p: Palette): boolean => p.lcd;

/** Same accent on a dark background (the LCD in the metal themes); for immersive screens drawn over artwork (player, lyrics). */
export function darkVariantOf(p: Palette): Palette {
  if (p.silver && !p.backlight) return p.metal === 'graphite' ? NIGHT_LCD_PALETTE : LCD_PALETTE;
  if (!p.isLight && !p.silver) return p;
  let dark = darkVariants.get(p);
  if (!dark) {
    dark = p.metal && p.backlight ? litLcdPalette(p.metal, p.backlight) : derivePalette('#0A0A0C', p.accent, 'none');
    darkVariants.set(p, dark);
  }
  return dark;
}

const ForceDarkContext = createContext(false);

/** Children render with a dark palette even when the theme is light, and on the LCD's in the metal themes. */
export function ForceDark({ children }: { children: ReactNode }) {
  return createElement(ForceDarkContext.Provider, { value: true }, children);
}

export type Metal = {
  /** The dark outline around every part. */
  edge: string;
  /** A plate, top to bottom: cards, tiles, buttons. */
  plate: readonly [string, string];
  /** The bevelled frame around a plate or a cover, corner to corner (`METAL_FRAME_ANGLE`). */
  frame: readonly [string, string, string];
};

const SILVER_METAL: Metal = { edge: '#10182C', plate: ['#FBFBFC', '#E6E8ED'], frame: ['#FFFFFF', '#A4ABB8 60%', '#E3E6EB'] };
const GRAPHITE_METAL: Metal = { edge: '#06080D', plate: ['#3D424E', '#2B2F38'], frame: ['#8D95A5', '#3A3F4A 60%', '#626A79'] };

/** The metal of the Silver theme or, in the dark, of Graphite; an LCD panel has the metal it is set in. */
export const metalOf = (colors: Palette): Metal => (colors.metal === 'graphite' ? GRAPHITE_METAL : SILVER_METAL);

/** The metal backdrop's shade at the bottom of the screen. */
export const metalShade = ({ bg, isLight }: Palette): string => blend(bg, '#000000', isLight ? 0.08 : 0.3);

export const METAL_FRAME_ANGLE = 135;
export const SILVER_EDGE_WIDTH = 1.5;

/** The edge of a card: a hairline, or in Silver the dark outline its other parts have. */
export function cardEdge(colors: Palette): ViewStyle {
  return colors.silver
    ? { borderWidth: SILVER_EDGE_WIDTH, borderColor: metalOf(colors).edge }
    : { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border };
}

/** The dark outline for a part that has no edge in other looks (fields, tiles): on Silver's metal and on its LCD panels. */
export function silverEdge(colors: Palette): ViewStyle | null {
  return colors.silver || isLcd(colors) ? { borderWidth: SILVER_EDGE_WIDTH, borderColor: metalOf(colors).edge } : null;
}

/** The inside of an LCD panel. Only the metal themes draw panels, and there the dark palette is the LCD's. */
export const LcdScope = ForceDark;

const scopes = new Map<string, Palette>();
const MAX_SCOPES = 60;

/** A palette of one page's own background and accent (a cover's colors); one object per pair, so it is a cache key too. */
export function scopedPalette(bg: string, accent: string): Palette {
  const key = `${bg}|${accent}`;
  let p = scopes.get(key);
  if (!p) {
    p = derivePalette(bg, accent, 'none');
    scopes.set(key, p);
    if (scopes.size > MAX_SCOPES) scopes.delete(scopes.keys().next().value!);
  }
  return p;
}

const PaletteContext = createContext<Palette | null>(null);

/**
 * Children take `value` as their palette, over the theme and ForceDark; null changes nothing. Always rendered, so colors
 * arriving after the first frame don't remount the page. Sheets and toasts are hosted outside and keep the theme's.
 */
export function PaletteScope({ value, children }: { value: Palette | null; children: ReactNode }) {
  return createElement(PaletteContext.Provider, { value }, children);
}

export function useColors(): Palette {
  const forceDark = useContext(ForceDarkContext);
  const scoped = useContext(PaletteContext);
  // Pass the store value through so the React Compiler sees the dependency.
  const palette = paletteOf(useStore(themeStore, (s) => s));
  return scoped ?? (forceDark ? darkVariantOf(palette) : palette);
}

/**
 * Theme-aware StyleSheet: `const useStyles = makeStyles((colors) => ({ ... }))` at module level, then
 * `const styles = useStyles()` in the component. Built once per palette.
 */
export function makeStyles<T extends Parameters<typeof StyleSheet.create>[0]>(
  factory: (colors: Palette) => T,
): () => Readonly<T> {
  const cache = new WeakMap<Palette, Readonly<T>>();
  return function useStyles() {
    const colors = useColors();
    let styles = cache.get(colors);
    if (!styles) {
      styles = StyleSheet.create(factory(colors));
      cache.set(colors, styles);
    }
    return styles;
  };
}

// ---------------------------------------------------------------------------------------------
// Static tokens

/** 8pt grid. */
export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 } as const;

export const radius = { sm: 8, md: 12, lg: 16, xl: 24, pill: 999 } as const;

const TV = Platform.OS === 'android' && Platform.isTV;

export const useType = makeStyles(
  (colors) =>
    scaledType({
      display: { fontSize: 34, lineHeight: 40, fontWeight: '800', letterSpacing: -1.1, color: colors.text },
      title: { fontSize: 28, lineHeight: 34, fontWeight: '800', letterSpacing: -0.8, color: colors.text },
      heading: { fontSize: 20, lineHeight: 26, fontWeight: '700', letterSpacing: -0.4, color: colors.text },
      subheading: { fontSize: 17, lineHeight: 22, fontWeight: '700', letterSpacing: -0.3, color: colors.text },
      body: { fontSize: 15, lineHeight: 20, fontWeight: '500', letterSpacing: -0.1, color: colors.text },
      bodyStrong: { fontSize: 15, lineHeight: 20, fontWeight: '600', letterSpacing: -0.2, color: colors.text },
      caption: { fontSize: 13, lineHeight: 18, fontWeight: '500', color: colors.textSecondary },
      micro: { fontSize: 11, lineHeight: 14, fontWeight: '700', letterSpacing: 0.6, color: colors.textSecondary },
      mono: {
        fontSize: 12,
        lineHeight: 16,
        fontWeight: '600',
        fontVariant: ['tabular-nums'],
        color: colors.textSecondary,
      },
    }),
);

/** A TV is read from the sofa: its type is larger, everywhere. */
function scaledType<T extends Record<string, TextStyle & { fontSize: number; lineHeight: number }>>(type: T): T {
  if (!TV) return type;
  for (const style of Object.values(type)) {
    style.fontSize = Math.round(style.fontSize * TV_TYPE_SCALE);
    style.lineHeight = Math.round(style.lineHeight * TV_TYPE_SCALE);
  }
  return type;
}

export type TypeVariant = keyof ReturnType<typeof useType>;

export const TAB_BAR_HEIGHT = 56;
export const MINI_PLAYER_HEIGHT = 60;
export const TRACK_ROW_HEIGHT = TV ? TV_ROW_HEIGHT : 64;

/**
 * Height of a two-line song row at the system font scale: the title and artist lines (bodyStrong 20 + caption 18 +
 * gap 2) grow with the font, the 24 px around them don't. 64 at the default scale; never less. For lists that must
 * know their row height up front (the queue's drag maths); other rows use minHeight and size themselves.
 */
export function trackRowHeight(fontScale: number): number {
  return Math.max(TRACK_ROW_HEIGHT, Math.ceil(40 * (fontScale || 1) + 24));
}

/** Deep, desaturated tile gradients for artwork fallbacks — brand-red first. */
const FALLBACK_GRADIENTS: readonly (readonly [string, string])[] = [
  ['#DC3135', '#5C0F12'],
  ['#8E2DE2', '#2A0E4A'],
  ['#2B5876', '#101C2B'],
  ['#C06C2B', '#3B1A08'],
  ['#1F8A70', '#0B2B24'],
  ['#B33771', '#3A0E22'],
  ['#4A5BD6', '#141A45'],
];

export function gradientFor(seed: string): readonly [string, string] {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return FALLBACK_GRADIENTS[Math.abs(h) % FALLBACK_GRADIENTS.length];
}

const navThemes = new WeakMap<Palette, Theme>();

export function navigationThemeFor(colors: Palette): Theme {
  let theme = navThemes.get(colors);
  if (!theme) {
    const base = colors.isLight ? DefaultTheme : DarkTheme;
    theme = {
      ...base,
      dark: !colors.isLight,
      colors: {
        ...base.colors,
        primary: colors.accent,
        background: colors.bg,
        card: colors.bg,
        text: colors.text,
        border: colors.border,
        notification: colors.accent,
      },
    };
    navThemes.set(colors, theme);
  }
  return theme;
}
