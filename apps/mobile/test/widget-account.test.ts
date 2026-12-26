import { describe, expect, test } from 'bun:test';

import { changedWidgetAccount } from '../modules/widget/account-pure';

const settings = {
  serverUrl: 'https://music.example',
  serverKind: 'blednify',
  accessToken: 'old',
  subsonic: null,
  jellyfin: null,
};

describe('widget account reset', () => {
  test('clears when a server is removed or a token is dropped or replaced', () => {
    expect(changedWidgetAccount({ ...settings, serverUrl: '' }, settings)).toBe(true);
    expect(changedWidgetAccount({ ...settings, accessToken: '' }, settings)).toBe(true);
    expect(changedWidgetAccount({ ...settings, accessToken: 'new' }, settings)).toBe(true);
  });

  test('clears when a Jellyfin or Subsonic account changes', () => {
    const jellyfin = { ...settings, serverKind: 'jellyfin', accessToken: '', jellyfin: { userId: 'one' } };
    const subsonic = { ...settings, serverKind: 'subsonic', accessToken: '', subsonic: { user: 'one' } };
    expect(changedWidgetAccount({ ...jellyfin, jellyfin: { userId: 'two' } }, jellyfin)).toBe(true);
    expect(changedWidgetAccount({ ...subsonic, subsonic: { user: 'two' } }, subsonic)).toBe(true);
  });

  test('keeps the surface for an unchanged connection', () => {
    expect(changedWidgetAccount({ ...settings, serverUrl: 'https://music.example/' }, settings)).toBe(false);
  });
});
