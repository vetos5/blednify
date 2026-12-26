/**
 * Which layout a window gets, as pure maths of its size in dp. Native and web share it; `ui/layout.ts` feeds it
 * the live window.
 */

/** From this width the web app swaps to the desktop shell (`ui/desktop`). */
export const WIDE_MIN_WIDTH = 768;
/** Android's own tablet line: a window whose short side is at least this is a tablet or an unfolded foldable. */
export const TABLET_MIN_SIDE = 600;
/** Below this a landscape window is too narrow for two columns (split screen, small popups). */
export const SPLIT_MIN_WIDTH = 520;

export type ScreenShape = {
  /** Both sides are tablet sized. */
  tablet: boolean;
  /** Wider than tall, with room for two columns. */
  split: boolean;
  /** A phone on its side: little height, so nothing may stack that can sit side by side. */
  short: boolean;
  /** The bottom chrome is one row (navigation beside the mini player) instead of two stacked bars. */
  row: boolean;
};

export const PORTRAIT_PHONE: ScreenShape = { tablet: false, split: false, short: false, row: false };

export function screenShape(width: number, height: number): ScreenShape {
  const tablet = Math.min(width, height) >= TABLET_MIN_SIDE;
  const split = width > height && width >= SPLIT_MIN_WIDTH;
  const short = split && !tablet;
  if (!tablet && !split) return PORTRAIT_PHONE;
  return { tablet, split, short, row: true };
}

/** A phone's browser (the installed iPhone web app): a finger, on a screen with a phone-sized short side. */
export function isTouchPhone(coarsePointer: boolean, screenWidth: number, screenHeight: number): boolean {
  return coarsePointer && Math.min(screenWidth, screenHeight) < TABLET_MIN_SIDE;
}

/** The desktop shell is for desktop browsers and tablets on the web, not for a phone turned sideways. */
export function desktopLayout({ web, width, touchPhone }: { web: boolean; width: number; touchPhone: boolean }): boolean {
  return web && !touchPhone && width >= WIDE_MIN_WIDTH;
}

/** Columns for cover grids (albums, artists, genre tiles). Two on a portrait phone. */
export function gridColumns(shape: ScreenShape, width: number): number {
  if (!shape.row) return 2;
  return Math.max(2, Math.floor((width - 24) / (shape.tablet ? 180 : 160)));
}

/** Side padding that keeps a column no wider than `max`, centred. */
export function readableMargin(width: number, max: number): number {
  return Math.max(0, Math.floor((width - max) / 2));
}

/** Width of the art pane beside the landscape player. `aspect` is the art's width to height. */
export function playerArtPane(width: number, height: number, aspect = 1): number {
  // The controls keep at least 300 dp: five transport buttons and the like button must stay 44 dp targets.
  return Math.floor(Math.max(0, Math.min(height * aspect, width * 0.52, width - 300)));
}

/** Width of the column with the cover and transport beside the lyrics lines. */
export function lyricsSideWidth(width: number): number {
  return Math.round(Math.min(420, Math.max(260, width * 0.38)));
}

/** Width of the header pane beside an album's (artist's, playlist's) track list. */
export function detailPaneWidth(width: number): number {
  return Math.round(Math.min(400, Math.max(240, width * 0.38)));
}

/** Width of the player column on a landscape tablet; lyrics or the queue take the rest. */
export function tabletPlayerWidth(width: number): number {
  return Math.round(Math.min(560, Math.max(360, width * 0.45)));
}

/**
 * How far below the top of the lyrics viewport the current line rests: 30%, unless the line is so tall that it
 * would run off the bottom, which only happens on a short screen.
 */
export function followOffset(viewportHeight: number, lineHeight: number): number {
  const rest = viewportHeight * 0.3;
  const fits = viewportHeight * 0.9 - lineHeight;
  return Math.max(0, Math.min(rest, Math.max(fits, 8)));
}
