// Credentials never reach logs or messages (core/util.ts redactSecrets, used by errorMessage and toApiError).
import { expect, test } from 'bun:test';

import { redactSecrets } from '../src/core/redact';

test('Subsonic token and salt in a quoted URL are blanked, the rest stays readable', () => {
  const url = 'https://music.example/rest/stream?u=demo&t=0123456789abcdef&s=abc123&v=1.16.1&c=blednify&id=42';
  expect(redactSecrets(`Failed to connect to ${url}`)).toBe(
    'Failed to connect to https://music.example/rest/stream?u=***&t=***&s=***&v=1.16.1&c=blednify&id=42',
  );
});

test("Jellyfin's ApiKey / api_key in a URL and the Token of a MediaBrowser header are blanked", () => {
  const url = 'https://jf/Audio/abc/universal?ApiKey=sekret1&api_key=sekret1&userId=u&deviceId=d';
  expect(redactSecrets(`failed: ${url}`)).toBe('failed: https://jf/Audio/abc/universal?ApiKey=***&api_key=***&userId=u&deviceId=d');
  expect(redactSecrets('MediaBrowser Client="Blednify", DeviceId="d", Token="sekret2"')).toBe('MediaBrowser Client="Blednify", DeviceId="d", Token="***"');
});

test('a Bearer token is blanked', () => {
  expect(redactSecrets('401 for Authorization: Bearer abc.DEF-123_x/y=')).toBe('401 for Authorization: Bearer ***');
});

test('messages without credentials are untouched', () => {
  const m = 'Unable to resolve host "music.example": No address associated with hostname';
  expect(redactSecrets(m)).toBe(m);
  expect(redactSecrets('status=200 total=5')).toBe('status=200 total=5');
});

