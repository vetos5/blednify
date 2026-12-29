import { describe, expect, test } from 'bun:test';

import {
  desktopLayout,
  detailPaneWidth,
  followOffset,
  gridColumns,
  isTouchPhone,
  lyricEdgeOpacity,
  lyricsSideWidth,
  playerArtPane,
  PORTRAIT_PHONE,
  readableMargin,
  screenShape,
  sheetBox,
  storyStage,
  tabletPlayerWidth,
} from '../src/ui/layout-pure';

const PHONE_PORTRAIT: [number, number][] = [
  [360, 640],
  [360, 800],
  [390, 844],
  [412, 915],
];
const PHONE_LANDSCAPE: [number, number][] = [
  [640, 360],
  [800, 360],
  [844, 390],
  [915, 412],
];

describe('screenShape', () => {
  test('a portrait phone changes nothing', () => {
    for (const [w, h] of PHONE_PORTRAIT) expect(screenShape(w, h)).toBe(PORTRAIT_PHONE);
  });

  test('a phone on its side is split and short', () => {
    for (const [w, h] of PHONE_LANDSCAPE) expect(screenShape(w, h)).toEqual({ tablet: false, split: true, short: true, row: true });
  });

  test('tablets and unfolded foldables', () => {
    expect(screenShape(800, 1280)).toEqual({ tablet: true, split: false, short: false, row: true });
    expect(screenShape(1280, 800)).toEqual({ tablet: true, split: true, short: false, row: true });
    expect(screenShape(673, 841)).toEqual({ tablet: true, split: false, short: false, row: true });
    expect(screenShape(841, 673)).toEqual({ tablet: true, split: true, short: false, row: true });
  });

  test('a small popup window wider than tall stays in the portrait layout', () => {
    expect(screenShape(400, 300)).toBe(PORTRAIT_PHONE);
  });
});

describe('web phones', () => {
  test('a phone on its side keeps the phone layout', () => {
    expect(isTouchPhone(true, 844, 390)).toBe(true);
    expect(isTouchPhone(true, 390, 844)).toBe(true);
    expect(desktopLayout({ web: true, width: 844, touchPhone: true })).toBe(false);
    expect(desktopLayout({ web: true, width: 932, touchPhone: true })).toBe(false);
  });

  test('tablets and desktop browsers keep the desktop layout', () => {
    expect(isTouchPhone(true, 1280, 800)).toBe(false);
    expect(isTouchPhone(false, 844, 390)).toBe(false);
    expect(desktopLayout({ web: true, width: 1280, touchPhone: false })).toBe(true);
    expect(desktopLayout({ web: true, width: 844, touchPhone: false })).toBe(true);
    expect(desktopLayout({ web: true, width: 767, touchPhone: false })).toBe(false);
  });

  test('native never gets it', () => {
    expect(desktopLayout({ web: false, width: 1280, touchPhone: false })).toBe(false);
  });
});

describe('sizes', () => {
  test('grid columns', () => {
    for (const [w, h] of PHONE_PORTRAIT) expect(gridColumns(screenShape(w, h), w)).toBe(2);
    expect(gridColumns(screenShape(800, 360), 800)).toBe(4);
    expect(gridColumns(screenShape(915, 412), 915)).toBe(5);
    expect(gridColumns(screenShape(800, 1280), 800)).toBe(4);
    expect(gridColumns(screenShape(1280, 800), 1280)).toBe(6);
  });

  test('readable column', () => {
    expect(readableMargin(390, 760)).toBe(0);
    expect(readableMargin(1280, 760)).toBe(260);
  });

  test('the player art leaves room for the controls', () => {
    for (const [w, h] of PHONE_LANDSCAPE) {
      for (const aspect of [1, 1.56]) {
        const art = playerArtPane(w, h, aspect);
        expect(art).toBeLessThanOrEqual(h * aspect);
        expect(w - art).toBeGreaterThanOrEqual(300);
      }
    }
    expect(playerArtPane(844, 390)).toBe(390);
    expect(playerArtPane(250, 200)).toBe(0);
  });

  test('side columns stay inside their limits', () => {
    for (const [w] of PHONE_LANDSCAPE) {
      expect(lyricsSideWidth(w)).toBeGreaterThanOrEqual(260);
      expect(w - lyricsSideWidth(w)).toBeGreaterThan(300);
      expect(w - detailPaneWidth(w)).toBeGreaterThanOrEqual(390);
    }
    expect(lyricsSideWidth(1600)).toBe(420);
    expect(detailPaneWidth(1600)).toBe(400);
    expect(tabletPlayerWidth(1280)).toBe(560);
    expect(tabletPlayerWidth(800)).toBe(360);
  });
});

describe('sheetBox', () => {
  const none = { top: 24, left: 0, right: 0 };

  test('is edge to edge and at most 86% high on a portrait phone', () => {
    expect(sheetBox(screenShape(390, 844), 390, 844, none)).toEqual({ left: 0, right: 0, maxHeight: 844 * 0.86 });
  });

  test('is a centred column using the whole height on a turned phone, clear of a side bar', () => {
    expect(sheetBox(screenShape(844, 390), 844, 390, none)).toEqual({ left: 142, right: 142, maxHeight: 358 });
    expect(sheetBox(screenShape(640, 360), 640, 360, { top: 0, left: 48, right: 0 })).toEqual({ left: 48, right: 40, maxHeight: 352 });
  });

  test('is a centred column on a tablet', () => {
    expect(sheetBox(screenShape(800, 1280), 800, 1280, none)).toEqual({ left: 120, right: 120, maxHeight: 1280 * 0.86 });
  });
});

describe('storyStage', () => {
  test('is the whole screen of a portrait phone', () => {
    expect(storyStage(390, 844)).toEqual({ width: 390, height: 844, scale: 1 });
    expect(storyStage(360, 640)).toEqual({ width: 360, height: 640, scale: 1 });
  });

  test('keeps the portrait composition on a turned phone and scales it to the height', () => {
    expect(storyStage(844, 390)).toEqual({ width: 384, height: 640, scale: 390 / 640 });
  });

  test('is a tall frame in a wide window with the height for it', () => {
    expect(storyStage(1280, 800)).toEqual({ width: 480, height: 800, scale: 1 });
    expect(storyStage(1440, 900)).toEqual({ width: 540, height: 900, scale: 1 });
  });
});

describe('followOffset', () => {
  test('rests at 30% when the line fits', () => {
    expect(followOffset(600, 40)).toBeCloseTo(180);
    expect(followOffset(300, 150)).toBeCloseTo(90);
  });

  test('moves up for a tall line in a short viewport, never past the top', () => {
    expect(followOffset(300, 220)).toBeCloseTo(50);
    expect(followOffset(300, 500)).toBeCloseTo(8);
    expect(followOffset(0, 40)).toBe(0);
  });
});

describe('lyricEdgeOpacity', () => {
  test('hides even a sliver of the next lyric and leaves the preceding row intact across the gap', () => {
    expect(lyricEdgeOpacity(450, 34, 500, 500)).toBe(1);
    expect(lyricEdgeOpacity(500, 34, 501, 500)).toBe(0);
  });

  test('a wrapped lyric appears as a unit, including its last row', () => {
    expect(lyricEdgeOpacity(420, 102, 500, 500)).toBe(0);
    expect(lyricEdgeOpacity(420, 102, 522, 500)).toBe(0);
    expect(lyricEdgeOpacity(420, 102, 530, 500)).toBeCloseTo(0.5);
    expect(lyricEdgeOpacity(420, 102, 538, 500)).toBe(1);
  });

  test('a verse taller than the screen can be read before its bottom comes into view', () => {
    expect(lyricEdgeOpacity(1000, 400, 1200, 240)).toBe(1);
  });
});
