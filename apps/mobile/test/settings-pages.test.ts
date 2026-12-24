import { expect, test } from 'bun:test';

import { SETTINGS_PAGES, settingsPageOf } from '../src/ui/settings/pages';

test('every settings page is found by its route param, anything else is not a page', () => {
  for (const page of Object.keys(SETTINGS_PAGES)) expect(settingsPageOf(page)).toBe(page as keyof typeof SETTINGS_PAGES);
  for (const bad of [undefined, '', 'nope', 'toString', ['server']]) expect(settingsPageOf(bad)).toBeNull();
});
