import { describe, expect, test } from 'bun:test';

import { noWidow } from '../src/ui/text';

const NBSP = ' ';

describe('noWidow', () => {
  test('joins the last two words with a no-break space', () => {
    expect(noWidow('so the server can’t read it.')).toBe(`so the server can’t read${NBSP}it.`);
  });
  test('touches only the last space', () => {
    const out = noWidow('one two three four');
    expect(out).toBe(`one two three${NBSP}four`);
    expect(out.split(' ')).toEqual(['one', 'two', `three${NBSP}four`]);
  });
  test('leaves one-word and empty text alone', () => {
    expect(noWidow('')).toBe('');
    expect(noWidow('Hello')).toBe('Hello');
    expect(noWidow('Hello.')).toBe('Hello.');
  });
  test('two words become one unbreakable unit', () => {
    expect(noWidow('Play next')).toBe(`Play${NBSP}next`);
  });
  test('a long last word is left alone so a line cannot overflow', () => {
    const t = 'Open it at https://example.com/a/very/long/path';
    expect(noWidow(t)).toBe(t);
    const wide = 'See configuration-documentation here';
    expect(noWidow(wide)).toBe(wide);
  });
  test('a long last pair is left alone', () => {
    const t = 'Check the internationalisation documentation';
    expect(noWidow(t)).toBe(t);
  });
  test('does not join across a line break', () => {
    expect(noWidow('First line.\nSecond')).toBe('First line.\nSecond');
    expect(noWidow('Intro\nlast words')).toBe(`Intro\nlast${NBSP}words`);
  });
  test('trailing whitespace is left as it is', () => {
    expect(noWidow('read it. ')).toBe('read it. ');
  });
  test('is idempotent', () => {
    const once = noWidow('so the server can’t read it.');
    expect(noWidow(once)).toBe(once);
  });
});
