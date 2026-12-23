// Pure geometry of the LCD's clock and analyser (components/deck/Lcd.tsx).

const ON: Record<string, string> = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };
/** The seven segments of a digit on a 10 x 18.5 grid. */
const SEGMENT: Record<string, string> = {
  a: 'M2 1h6L7 2.5H3z',
  g: 'M2.5 8.5h5l.7.75-.7.75h-5l-.7-.75z',
  d: 'M3 16h4l1 1.5H2z',
  f: 'M1 2l1.5 1.5v4L1 8.5z',
  b: 'M9 2 7.5 3.5v4L9 8.5z',
  e: 'M1 10l1.5 1v4L1 16.5z',
  c: 'M9 10l-1.5 1v4L9 16.5z',
};
export const DIGIT_W = 10;
export const DIGIT_H = 18.5;
export const COLON_W = 4;
export const COLON_PATH = 'M1 5h2v2H1zM1 11.5h2v2H1z';

/** The lit and the unlit segments of a digit, as two paths. */
export function segmentsOf(digit: string): { lit: string; ghost: string } {
  const on = ON[digit] ?? '';
  const pick = (lit: boolean) =>
    Object.keys(SEGMENT)
      .filter((k) => on.includes(k) === lit)
      .map((k) => SEGMENT[k])
      .join('');
  return { lit: pick(true), ghost: pick(false) };
}

export const BAR_W = 3;
export const BAR_GAP = 1;
/** Frames in the analyser's strip. The first is the resting one, shown while nothing plays. */
export const SPECTRUM_FRAMES = 16;

export const spectrumWidth = (bars: number): number => bars * (BAR_W + BAR_GAP);

/**
 * Every frame of the analyser side by side, as one path: showing another frame moves the strip, so a step costs one
 * transform and no new picture. The heights are made up (nothing listens to the audio), falling off to the right like
 * real music's do; the same strip every time.
 */
export function spectrumStrip(bars: number, height: number): string {
  let s = 11;
  const rand = () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
  let d = '';
  for (let f = 0; f < SPECTRUM_FRAMES; f++)
    for (let i = 0; i < bars; i++) {
      const slope = 1 - (i / bars) * 0.55;
      const h = f === 0 ? 1.5 : Math.max(1.5, Math.round(height * slope * (0.3 + rand() * 0.7) * 2) / 2);
      d += `M${f * spectrumWidth(bars) + i * (BAR_W + BAR_GAP)} ${height - h}h${BAR_W}v${h}h-${BAR_W}z`;
    }
  return d;
}

/** Another frame than the one on show, never the resting one. `rand` is injectable for tests. */
export function nextFrame(current: number, rand: () => number = Math.random): number {
  const n = SPECTRUM_FRAMES - 1;
  const next = 1 + Math.floor(rand() * n);
  return next === current ? 1 + (current % n) : next;
}
