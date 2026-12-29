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

/** Widest a bottom sheet gets when the window is wider than a portrait phone. */
export const SHEET_MAX_WIDTH = 560;

/**
 * Where a bottom sheet sits. A portrait phone: edge to edge, up to 86% of the height. Turned or tablet sized: a
 * centred column clear of the side insets. A turned phone has no height to spare, so it may use all of it.
 */
export function sheetBox(
  shape: ScreenShape,
  width: number,
  height: number,
  insets: { top: number; left: number; right: number },
): { left: number; right: number; maxHeight: number } {
  const margin = shape.row ? readableMargin(width, SHEET_MAX_WIDTH) : 0;
  return {
    left: shape.row ? Math.max(margin, insets.left) : 0,
    right: shape.row ? Math.max(margin, insets.right) : 0,
    maxHeight: shape.short ? height - insets.top - 8 : height * 0.86,
  };
}

/** The height the Wrapped cards are composed for: the smallest portrait phone. */
const STORY_HEIGHT = 640;

/**
 * The frame of the Wrapped story in a window: the cards' own size, and the scale that fits them. A phone's whole
 * screen, or a tall frame in the middle of a wider one. On a turned phone the cards keep their portrait
 * composition and shrink to the height.
 */
export function storyStage(width: number, height: number): { width: number; height: number; scale: number } {
  const turned = width > height && height < STORY_HEIGHT;
  const scale = turned ? height / STORY_HEIGHT : 1;
  const tall = turned ? STORY_HEIGHT : height;
  return { width: Math.min(turned ? width / scale : width, 560, Math.max(360, Math.round(tall * 0.6))), height: tall, scale };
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

/** Reveal a whole lyric once it clears the seek bar. Very tall verses must stay readable as they scroll in. */
export function lyricEdgeOpacity(top: number, height: number, viewportBottom: number, viewportHeight: number): number {
  'worklet';
  const bottom = top + Math.min(height, viewportHeight * 0.35);
  const distance = viewportBottom - bottom;
  const t = Math.max(0, Math.min(1, distance / 16));
  return t * t * (3 - 2 * t);
}
