import { expect, test } from 'bun:test';

import { navStyleShown } from '../src/ui/chrome-geometry';
import { SETTINGS_PAGES, settingsPageOf } from '../src/ui/settings/pages';

test('every settings page is found by its route param, anything else is not a page', () => {
  for (const page of Object.keys(SETTINGS_PAGES)) expect(settingsPageOf(page)).toBe(page as keyof typeof SETTINGS_PAGES);
  for (const bad of [undefined, '', 'nope', 'toString', ['server']]) expect(settingsPageOf(bad)).toBeNull();
});

test('fewer effects shows Expressive as Floating and leaves the other styles alone', () => {
  expect(navStyleShown('expressive', true)).toBe('floating');
  expect(navStyleShown('expressive', false)).toBe('expressive');
  for (const s of ['classic', 'floating', 'deck'] as const) expect(navStyleShown(s, true)).toBe(s);
});
