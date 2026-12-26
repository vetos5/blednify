/** What the player and the album page wear: the chosen style, and the colors taken from the cover. */
import { useState } from 'react';

import {
  coverColorsFor,
  DARK_INK,
  fitAccent,
  fitGround,
  LIGHT_INK,
  useCoverColors,
  useThemePref,
  type CoverColors,
  type PlayerStyle,
} from '@/core';

import { gradientFor, scopedPalette, useColors, type Palette } from './theme';

export type Look = {
  /** Classic in the metal themes, which draw their own player. */
  style: PlayerStyle;
  /** The page's own palette; null = the theme's. */
  palette: Palette | null;
  /** The color a page's gradient starts from (Flat, Vinyl, Cassette); null = none. */
  top: string | null;
};

/** The chosen player style; the metal themes keep their own player. */
export function usePlayerStyle(): PlayerStyle {
  const { playerStyle } = useThemePref();
  return useColors().silver ? 'classic' : (playerStyle ?? 'classic');
}

/**
 * `uri` and `label` are the cover's: without a readable cover the colors are those of its fallback tile. `accent` is a
 * custom album look's: a color, 'none', or absent for the cover's own.
 */
export function useLook({ uri, label, place, accent: custom }: { uri: string | null; label: string; place: 'player' | 'album'; accent?: string }): Look {
  const pref = useThemePref();
  const base = useColors();
  const style = usePlayerStyle();
  const mode = base.silver ? 'off' : coverColorsFor({ ...pref, playerStyle: style });
  const colored = place === 'player' ? mode !== 'off' : mode === 'all';
  const read = useCoverColors(uri, colored);
  // While the next song's cover is being read, the last one's colors stay: no flash through the theme's.
  const [held, setHeld] = useState<CoverColors | null>(null);
  if (read && read !== held) setHeld(read);
  const cover = read === undefined ? held : read;

  // A Poster page is dark like the player: the art runs under the status bar.
  const light = base.isLight && style !== 'poster';
  const ink = light ? DARK_INK : LIGHT_INK;
  const own = custom && custom !== 'none' ? custom : null;

  if (!colored || (read === undefined && !held)) {
    const dark = place === 'album' && style === 'poster' && base.isLight;
    const bg = dark ? '#0A0A0C' : base.bg;
    const picked = own ?? (custom === 'none' ? (dark ? LIGHT_INK : base.text) : null);
    const palette = picked ? scopedPalette(bg, fitAccent(picked, bg, 3)) : dark ? scopedPalette(bg, fitAccent(base.accent, bg, 3)) : null;
    const top = style === 'flat' && !base.silver ? fitGround(base.accent, { light, ratio: light ? 9 : 5.5 }) : null;
    return { style, palette, top };
  }

  const [hash] = gradientFor(label);
  const main = cover?.main ?? hash;
  const edge = cover?.edge ?? hash;
  const vivid = cover ? (cover.accents[0] ?? null) : hash;

  const ground =
    style === 'flat'
      ? base.bg
      : style === 'poster'
        ? fitGround(edge, { light })
        : fitGround(main, { light, ratio: light ? 12 : style === 'classic' ? 11 : 10 });
  const top = style === 'flat' || style === 'vinyl' || style === 'cassette' ? fitGround(main, { light, ratio: light ? 9 : 5.5 }) : null;
  const wanted = custom === 'none' ? null : (own ?? vivid);
  // Stands out from the lighter of the page's two colors as a control has to (3:1); accent-colored text is the palette's
  // `accentText`, derived at 4.5:1. A grey cover has no accent: the ink stands in.
  const accent = wanted ? fitAccent(wanted, top ?? ground, 3) : ink;
  return { style, palette: scopedPalette(ground, accent), top };
}
