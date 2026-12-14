// Helpers for running text, kept free of React so they can be tested.

const NBSP = ' ';
/** A last word longer than this, or a last pair longer than `MAX_PAIR`, is left alone: glued together it could overflow a narrow line. */
const MAX_LAST_WORD = 12;
const MAX_PAIR = 24;
const LAST_TWO_WORDS = /(\S+) (\S+)$/;

/**
 * Joins the last two words of a paragraph with a no-break space, so the last line is never a single word
 * ("…the server can’t read / it."). Short last pairs only; text without a second word, or ending in a long
 * word (a URL, a path), comes back unchanged. Idempotent.
 */
export function noWidow(text: string): string {
  const m = LAST_TWO_WORDS.exec(text);
  if (!m) return text;
  const [, head, last] = m;
  if (last.length > MAX_LAST_WORD || head.length + 1 + last.length > MAX_PAIR) return text;
  return text.slice(0, m.index) + head + NBSP + last;
}
