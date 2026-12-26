// Pure theme-preference model: storage migration and the share code.
import { describe, expect, test } from 'bun:test';

import {
  DEFAULT_THEME_PREF,
  MAX_USER_THEMES,
  THEME_PREF_VERSION,
  cleanThemeName,
  coverColorsFor,
  decodeThemeCode,
  encodeThemeCode,
  hexOrNull,
  newUserThemeId,
  nextThemeName,
  parseThemePref,
  type UserTheme,
} from '../src/core/theme-pref';

const mine: UserTheme = { id: 'user:abc123', name: 'Dusk', bg: '#101820', accent: '#FEE715', backdrop: 'glow' };

describe('parseThemePref (storage migration)', () => {
  test('nothing stored, or garbage, gives the default look', () => {
    expect(parseThemePref(null)).toEqual(DEFAULT_THEME_PREF);
    expect(parseThemePref('')).toEqual(DEFAULT_THEME_PREF);
    expect(parseThemePref('{not json')).toEqual(DEFAULT_THEME_PREF);
    expect(parseThemePref('[1,2]')).toEqual(DEFAULT_THEME_PREF);
    expect(parseThemePref('"x"')).toEqual(DEFAULT_THEME_PREF);
  });

  test('a v1 blob (no backdrop, custom or v) keeps its theme and gains the new fields', () => {
    const v1 = JSON.stringify({ preset: 'ocean', accent: '#F472B6', background: null });
    expect(parseThemePref(v1)).toEqual({ preset: 'ocean', accent: '#F472B6', background: null, backdrop: null, custom: [], v: THEME_PREF_VERSION });
  });

  test('a v1 blob with custom colors in short or lower case form is normalised', () => {
    const v1 = JSON.stringify({ preset: 'ocean', accent: '#f0a', background: '0a0a0c' });
    const p = parseThemePref(v1);
    expect(p.accent).toBe('#FF00AA');
    expect(p.background).toBe('#0A0A0C');
  });

  test('round trips a v2 blob', () => {
    const v2 = { preset: mine.id, accent: '#22D3EE', background: null, backdrop: 'stars', custom: [mine], v: 2 };
    expect(parseThemePref(JSON.stringify(v2))).toEqual(v2);
  });

  test('a damaged field falls back alone and never costs the rest', () => {
    const p = parseThemePref(JSON.stringify({ preset: 'oled', accent: 'red', background: 42, backdrop: 'disco', custom: 'x' }));
    expect(p).toEqual({ preset: 'oled', accent: null, background: null, backdrop: null, custom: [], v: 2 });
  });

  test('a retired preset becomes a saved theme with the same look, tweaks kept', () => {
    const p = parseThemePref(JSON.stringify({ preset: 'starry', accent: '#22D3EE', custom: [mine], v: 2 }));
    expect(p).toMatchObject({ preset: 'user:starry', accent: '#22D3EE', background: null, backdrop: null });
    expect(p.custom).toEqual([mine, { id: 'user:starry', name: 'Starry night', bg: '#060A1A', accent: '#F5C451', backdrop: 'stars' }]);
    expect(parseThemePref(JSON.stringify(p))).toEqual(p);
  });

  test('a retired preset with a full list of saved themes keeps its look as custom colors', () => {
    const full = Array.from({ length: 24 }, (_, i) => ({ ...mine, id: `user:t${i}` }));
    const p = parseThemePref(JSON.stringify({ preset: 'aurora', custom: full }));
    expect(p).toMatchObject({ preset: 'blednify', accent: '#2EE6A6', background: '#05110E', backdrop: 'glow' });
    expect(p.custom).toHaveLength(24);
  });

  test('damaged saved themes are dropped one by one', () => {
    const bad = [
      null,
      'x',
      { ...mine, id: 'dusk' },
      { ...mine, id: 'user:' },
      { ...mine, name: '   ' },
      { ...mine, bg: 'nope' },
      { ...mine, accent: undefined },
      mine,
      { ...mine, name: 'Dup id' },
    ];
    expect(parseThemePref(JSON.stringify({ preset: 'blednify', custom: bad })).custom).toEqual([mine]);
  });

  test('an unknown backdrop on a saved theme becomes none', () => {
    const p = parseThemePref(JSON.stringify({ preset: 'blednify', custom: [{ ...mine, backdrop: 'x' }] }));
    expect(p.custom?.[0].backdrop).toBe('none');
  });

  test('a selected user theme that is gone falls back to the default preset', () => {
    expect(parseThemePref(JSON.stringify({ preset: 'user:gone00', custom: [mine] })).preset).toBe('blednify');
    expect(parseThemePref(JSON.stringify({ preset: mine.id, custom: [mine] })).preset).toBe(mine.id);
  });

  test('caps the number of saved themes', () => {
    const many = Array.from({ length: MAX_USER_THEMES + 5 }, (_, i) => ({ ...mine, id: `user:t${i}` }));
    expect(parseThemePref(JSON.stringify({ preset: 'blednify', custom: many })).custom).toHaveLength(MAX_USER_THEMES);
  });
});

describe('names, ids, hex', () => {
  test('hexOrNull', () => {
    expect(hexOrNull('#abc')).toBe('#AABBCC');
    expect(hexOrNull(' 0a0a0c ')).toBe('#0A0A0C');
    for (const bad of ['', '#12', '#12345', '#1234567', '#GGGGGG', null, 5, undefined]) expect(hexOrNull(bad)).toBeNull();
  });

  test('cleanThemeName drops control characters, collapses space and caps the length', () => {
    expect(cleanThemeName('  My\n\tnight   sky\u0000 ')).toBe('My night sky');
    expect(cleanThemeName('x'.repeat(100))).toHaveLength(32);
    expect(cleanThemeName('   ')).toBeNull();
    expect(cleanThemeName(7)).toBeNull();
  });

  test('ids are namespaced and never collide', () => {
    const seq = [0.5, 0.5, 0.25];
    let i = 0;
    const a = newUserThemeId([], () => seq[i++]);
    expect(a.startsWith('user:')).toBe(true);
    const b = newUserThemeId([{ ...mine, id: a }], () => seq[i++ % 3]);
    expect(b).not.toBe(a);
  });

  test('default name counts up', () => {
    expect(nextThemeName([])).toBe('My theme');
    expect(nextThemeName([{ ...mine, name: 'My theme' }])).toBe('My theme 2');
    expect(nextThemeName([{ ...mine, name: 'my theme' }, { ...mine, id: 'user:b', name: 'My theme 2' }])).toBe('My theme 3');
  });
});

describe('theme share code', () => {
  const draft = { name: 'Midnight rose', bg: '#0A0A0C', accent: '#F472B6', backdrop: 'stars' as const };

  test('has the documented shape', () => {
    expect(encodeThemeCode(draft)).toBe('blednify-theme:v1:Midnight%20rose:0A0A0C:F472B6:stars');
  });

  test('round trips, including names with colons, emoji and non-latin text', () => {
    for (const name of ['a:b:c', 'Ніч 🌙', '100% [test]/?#']) {
      const r = decodeThemeCode(encodeThemeCode({ ...draft, name }));
      expect(r).toEqual({ ok: true, theme: { ...draft, name } });
    }
  });

  test('tolerates surrounding whitespace and lower case hex', () => {
    expect(decodeThemeCode('  blednify-theme:v1:X:0a0a0c:f472b6:none \n')).toEqual({
      ok: true,
      theme: { name: 'X', bg: '#0A0A0C', accent: '#F472B6', backdrop: 'none' },
    });
  });

  test('refuses anything that is not exactly a v1 code', () => {
    const ok = 'blednify-theme:v1:X:0A0A0C:F472B6:none';
    const bad = [
      '',
      '   ',
      'hello',
      'blednify-theme:v2:X:0A0A0C:F472B6:none',
      'BLEDNIFY-THEME:v1:X:0A0A0C:F472B6:none',
      'blednify-theme:v1:X:0A0A0C:F472B6',
      `${ok}:extra`,
      'blednify-theme:v1:X:#0A0A0C:F472B6:none',
      'blednify-theme:v1:X:0A0A0:F472B6:none',
      'blednify-theme:v1:X:0A0A0C:F472B6Z:none',
      'blednify-theme:v1:X:0A0A0C:F472B6:disco',
      'blednify-theme:v1::0A0A0C:F472B6:none',
      'blednify-theme:v1:%20%20:0A0A0C:F472B6:none',
      'blednify-theme:v1:%E0%A4%A:0A0A0C:F472B6:none',
      'blednify-theme:v1:a%00b%0A:0A0A0C:F472B6:none'.replace('a%00b%0A', '%00%0A'),
      `${ok}${'x'.repeat(400)}`,
      'javascript:alert(1)',
    ];
    for (const input of bad) expect({ input, ok: decodeThemeCode(input).ok }).toEqual({ input, ok: false });
    expect(decodeThemeCode(ok).ok).toBe(true);
  });

  test('a name is cleaned on import (control characters, length)', () => {
    const r = decodeThemeCode(`blednify-theme:v1:${encodeURIComponent(`a\u0000b${'z'.repeat(80)}`)}:0A0A0C:F472B6:none`);
    expect(r.ok && r.theme.name.length).toBe(32);
    expect(r.ok && r.theme.name.startsWith('a b')).toBe(true);
  });
});

describe('player style, cover colors, lyric line', () => {
  test('only known values survive a reload; classic is stored as nothing', () => {
    for (const playerStyle of ['poster', 'flat', 'vinyl', 'cassette']) {
      expect(parseThemePref(JSON.stringify({ playerStyle })).playerStyle).toBe(playerStyle as never);
    }
    for (const bad of ['classic', 'Poster', 'ipod', 1, true, null, {}]) {
      expect(parseThemePref(JSON.stringify({ playerStyle: bad })).playerStyle).toBeUndefined();
    }
    expect(parseThemePref('{"coverColors":"off"}').coverColors).toBe('off');
    expect(parseThemePref('{"coverColors":"yes"}').coverColors).toBeUndefined();
    expect(parseThemePref('{"lyricLine":true}').lyricLine).toBe(true);
    expect(parseThemePref('{"lyricLine":"true"}').lyricLine).toBeUndefined();
  });

  test('a user who touched nothing keeps exactly the old preference', () => {
    expect(parseThemePref('{}')).toEqual(DEFAULT_THEME_PREF);
  });

  test('cover colors follow the style until picked', () => {
    expect(coverColorsFor({})).toBe('off');
    expect(coverColorsFor({ playerStyle: 'poster' })).toBe('all');
    expect(coverColorsFor({ playerStyle: 'flat' })).toBe('all');
    expect(coverColorsFor({ playerStyle: 'vinyl' })).toBe('player');
    expect(coverColorsFor({ playerStyle: 'cassette' })).toBe('player');
    expect(coverColorsFor({ playerStyle: 'poster', coverColors: 'off' })).toBe('off');
    expect(coverColorsFor({ coverColors: 'all' })).toBe('all');
  });
});
