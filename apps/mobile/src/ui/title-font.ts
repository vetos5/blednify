/** The title typefaces a custom album look can pick: the system's families, and the Deck's pixel font (Tiny5). */
import { useFonts } from 'expo-font';
import { Platform, type TextStyle } from 'react-native';

import type { TitleFont } from '@/core';
import { msg } from '@/i18n';

export const TITLE_FONT_NAMES: Record<TitleFont, string> = { serif: msg('Serif'), mono: msg('Mono'), condensed: msg('Condensed'), pixel: msg('Pixel') };

const FAMILY: Record<TitleFont, string> = {
  serif: Platform.select({ android: 'serif', ios: 'Georgia', default: 'Georgia, "Noto Serif", "Times New Roman", serif' }),
  mono: Platform.select({ android: 'monospace', ios: 'Menlo', default: 'ui-monospace, "Roboto Mono", "DejaVu Sans Mono", Menlo, monospace' }),
  condensed: Platform.select({
    android: 'sans-serif-condensed',
    ios: 'AvenirNextCondensed-Bold',
    default: '"Avenir Next Condensed", "Roboto Condensed", "Arial Narrow", "Liberation Sans Narrow", sans-serif-condensed, sans-serif',
  }),
  pixel: 'Tiny5',
};

/** The style of a title in `font`; nothing for the default face. */
export function titleFont(font: string | undefined): TextStyle | undefined {
  if (!font || !(font in FAMILY)) return undefined;
  const family = FAMILY[font as TitleFont];
  // Tiny5 has one weight and small glyphs.
  return font === 'pixel' ? { fontFamily: family, fontWeight: '400', letterSpacing: 0 } : { fontFamily: family, letterSpacing: -0.2 };
}

/** Loads the pixel face where a title may use it. */
export function useTitleFonts(): void {
  useFonts({ Tiny5: require('../../assets/fonts/Tiny5.ttf') });
}
