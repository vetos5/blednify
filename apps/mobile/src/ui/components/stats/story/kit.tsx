import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import type { AppTrack, Summary } from '@/core';

/** Near-black base of every card (the procedural backgrounds glow on top of it). */
export const INK = '#09090C';

/** Height of the story chrome (progress segments + brand row) under the top inset. */
export const CHROME = 70;

/** Per-card text colours, picked to sit on that card's procedural background (story art: same in every theme). */
export const ACCENT = {
  intro: '#FF8C7A',
  minutes: '#D5F75E',
  minutesNum: '#72EBDF',
  clock: '#C9B8FF',
  artists: '#FFA38C',
  topSong: '#FF9DB0',
  songs: '#8FE6FF',
  highlights: '#FFD36A',
} as const;

/** A softer version of an accent for secondary lines. */
export const soft = (hex: string, alpha = 0.72) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
};

export type StoryArt = {
  /** Top songs as playable tracks (for their covers), in summary order. */
  tracks: AppTrack[];
  /** Each top artist's top song (its cover stands in for the artist's picture), in summary order. */
  artists: AppTrack[];
};

export type CardProps = {
  summary: Summary;
  title: string;
  art: StoryArt;
  /** Size of the story frame. */
  box: { width: number; height: number };
  insets: { top: number; bottom: number };
  /** A finger-sized height in the frame's own units (more than 44 when the frame is scaled down). */
  touch: number;
  onReplay: () => void;
};

/**
 * Font size so the longest word of `text` fits `width` in a heavy face (≈0.6 em per character), between min and max.
 */
export function fitFont(text: string, width: number, max: number, min = 26, perChar = 0.6): number {
  const longest = text.split(/\s+/).reduce((n, w) => Math.max(n, w.length), 1);
  return Math.round(Math.max(min, Math.min(max, width / (longest * perChar))));
}

/** Font size so all of `text` fits on one line `width` wide in a heavy face, between min and max. */
export function fitLine(text: string, width: number, max: number, min = 18, perChar = 0.56): number {
  return Math.round(Math.max(min, Math.min(max, width / (Math.max(1, text.length) * perChar))));
}

/** The card's content column: clears the chrome and the insets, centred, capped in width. */
export function Body({
  insets,
  children,
  align = 'center',
  justify = 'center',
  style,
  pointerEvents,
}: {
  insets: CardProps['insets'];
  children: ReactNode;
  align?: 'center' | 'stretch';
  justify?: 'center' | 'flex-start' | 'space-between';
  style?: StyleProp<ViewStyle>;
  /** Cards without buttons leave this unset: touches fall through to the story's tap zones. */
  pointerEvents?: 'box-none';
}) {
  return (
    <View
      style={[
        kit.body,
        { paddingTop: insets.top + CHROME, paddingBottom: insets.bottom + 36, alignItems: align, justifyContent: justify },
        style,
      ]}
      pointerEvents={pointerEvents}>
      {children}
    </View>
  );
}

/** Width the content column gets inside a frame `width` wide. */
export const contentWidth = (width: number) => Math.min(width, 560) - 48;

export const kit = StyleSheet.create({
  fill: StyleSheet.absoluteFill,
  body: { flex: 1, paddingHorizontal: 24, width: '100%', maxWidth: 560, alignSelf: 'center' },
  center: { alignItems: 'center' },
  centerText: { textAlign: 'center' },
  flex: { flex: 1 },
  kicker: { fontSize: 14, lineHeight: 18, fontWeight: '900', letterSpacing: 1.8, textAlign: 'center' },
  headline: { fontSize: 40, lineHeight: 42, fontWeight: '900', letterSpacing: -1.8, textAlign: 'center' },
  heading: { fontSize: 38, lineHeight: 40, fontWeight: '900', letterSpacing: -1.7 },
  lead: { fontSize: 19, lineHeight: 25, fontWeight: '700', letterSpacing: -0.3, textAlign: 'center' },
  unit: { fontSize: 30, lineHeight: 34, fontWeight: '900', letterSpacing: -1.1, textAlign: 'center' },
  pill: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '900',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
    overflow: 'hidden',
    textAlign: 'center',
  },
  hairline: { height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.22)' },
});
