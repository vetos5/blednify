import { describe, expect, test } from 'bun:test';

import { applyLanguage, languageFor, LANGUAGES, t, tn, tx } from '../src/i18n';
import { plural as listPlural } from '../src/ui/format';
import { sourceKeys } from './i18n-keys';

const keys = sourceKeys();
const params = (s: string) => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort().join(' ');

test('every key in the source is a literal', () => {
  expect(keys.errors).toEqual([]);
});

describe.each(LANGUAGES.filter((l) => l.code !== 'en').map((l) => [l.code, l] as const))('%s', (_, lang) => {
  const all = new Set([...keys.texts, ...keys.plurals]);

  test('translates every text the app shows', () => {
    expect([...all].filter((k) => !(k in lang.messages))).toEqual([]);
  });

  test('holds no stale key', () => {
    expect(Object.keys(lang.messages).filter((k) => !all.has(k))).toEqual([]);
  });

  test('keeps the parameters of each text', () => {
    const wrong = [...keys.texts].filter((k) => {
      const value = lang.messages[k];
      return value !== undefined && (typeof value !== 'string' || params(value) !== params(k.split('|')[0]!));
    });
    expect(wrong).toEqual([]);
  });

  test('has every plural form, with the parameters', () => {
    const forms = new Set(Array.from({ length: 200 }, (_, n) => lang.plural(n)));
    const wrong = [...keys.plurals].filter((k) => {
      const value = lang.messages[k];
      if (value === undefined) return false;
      if (typeof value === 'string') return true;
      return [...forms].some((form) => value[form] === undefined || (k.includes('{') && params(value[form]!) !== params(k)));
    });
    expect(wrong).toEqual([]);
  });
});

test('Ukrainian plurals are one, few and many', () => {
  const uk = LANGUAGES.find((l) => l.code === 'uk')!;
  expect([1, 21, 101].map(uk.plural)).toEqual(['one', 'one', 'one']);
  expect([2, 4, 22, 1.5].map(uk.plural)).toEqual(['few', 'few', 'few', 'few']);
  expect([0, 5, 11, 12, 14, 25, 111].map(uk.plural)).toEqual(Array(7).fill('many'));
});

test('the system language picks a language, English otherwise', () => {
  expect(languageFor('uk_UA')).toBe('uk');
  expect(languageFor('uk')).toBe('uk');
  expect(languageFor('de-DE')).toBe('en');
  expect(languageFor(undefined)).toBe('en');
});

test('switching the language changes every kind of text', () => {
  try {
    applyLanguage('uk');
    expect(tn('{pitch} semitone', '{pitch} semitones', 1, { pitch: '−1' })).toBe('−1 півтон');
    expect(tn('{pitch} semitone', '{pitch} semitones', 3, { pitch: '+3' })).toBe('+3 півтони');
    expect(t('Save')).toBe('Зберегти');
    expect(tx('tab', 'Queue')).toBe('У чергу');
    expect(tn('{count} song', '{count} songs', 3)).toBe('3 пісні');
    expect(listPlural(21, 'song')).toBe('21 пісня');
    expect(t('Added · {result}', { result: 'x' })).toBe('Додано · x');
  } finally {
    applyLanguage('en');
  }
  expect(t('Save')).toBe('Save');
  expect(tx('tab', 'Queue')).toBe('Queue');
  expect(listPlural(21, 'song')).toBe('21 songs');
});
