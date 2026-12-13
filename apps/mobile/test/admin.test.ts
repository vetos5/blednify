// The pure part of the admin client (core/admin-pure.ts): request building, error wording, upload names and limits.
// The fetch / XHR / store parts of core/admin.ts are not covered here.
import { describe, expect, test } from 'bun:test';

import {
  adminCheckError,
  adminErrorText,
  buildAdminRequest,
  isTooBig,
  pickedUploadMime,
  pickedUploadName,
  tooBigText,
  uploadErrorText,
  uploadFileName,
} from '../src/core/admin-pure';
import { ApiError } from '../src/core/api-error';

const BASE = 'https://music.example.com';

describe('buildAdminRequest', () => {
  test('a JSON request carries only the admin token, never the listen token', () => {
    const r = buildAdminRequest('PATCH', '/api/tracks/abc', { base: BASE, token: 'adm', body: { title: 'T' } });
    expect(r.url).toBe(`${BASE}/api/tracks/abc`);
    expect(r.init.method).toBe('PATCH');
    expect(r.init.headers).toEqual({ Accept: 'application/json', Authorization: 'Bearer adm', 'Content-Type': 'application/json' });
    expect(r.init.body).toBe('{"title":"T"}');
  });

  test('without a body there is no Content-Type and no body', () => {
    const r = buildAdminRequest('DELETE', '/api/tracks/abc', { base: BASE, token: 'adm' });
    expect(r.init.headers).toEqual({ Accept: 'application/json', Authorization: 'Bearer adm' });
    expect(r.init.body).toBeUndefined();
  });

  test('a falsy body still counts as a body (null and 0 are sent)', () => {
    expect(buildAdminRequest('POST', '/x', { base: BASE, token: 't', body: null }).init.body).toBe('null');
    expect(buildAdminRequest('POST', '/x', { base: BASE, token: 't', body: 0 }).init.headers['Content-Type']).toBe('application/json');
  });

  test('the token is trimmed (a pasted trailing newline must not reach the header)', () => {
    expect(buildAdminRequest('POST', '/x', { base: BASE, token: '  adm\n', body: {} }).init.headers.Authorization).toBe('Bearer adm');
  });

  test('no server or no token is an ApiError with a message that says what to do', () => {
    const fail = (base: string, token: string) => {
      try {
        buildAdminRequest('POST', '/x', { base, token });
      } catch (e) {
        return e;
      }
      return null;
    };
    expect(fail('', 'adm')).toBeInstanceOf(ApiError);
    expect((fail('', 'adm') as ApiError).message).toBe('No server configured');
    expect((fail(BASE, '   ') as ApiError).message).toBe('Enter the admin token in Settings');
    expect((fail('', '') as ApiError).message).toBe('No server configured'); // the server is checked first
    expect((fail(BASE, '') as ApiError).status).toBeNull();
  });
});

describe('adminErrorText', () => {
  test('401 is always "token rejected", whatever the body says', () => {
    expect(adminErrorText(401, { error: 'unauthorized' })).toBe('Admin token was rejected');
    expect(adminErrorText(401, null)).toBe('Admin token was rejected');
  });

  test("uses the server's own error text", () => {
    expect(adminErrorText(400, { error: 'ids must be an array' })).toBe('ids must be an array');
  });

  test('falls back to the status for no body, a body without text, or a non-string error', () => {
    expect(adminErrorText(500, null)).toBe('HTTP 500');
    expect(adminErrorText(502, {})).toBe('HTTP 502');
    expect(adminErrorText(400, { error: { code: 1 } })).toBe('HTTP 400');
    expect(adminErrorText(404, 'Not Found')).toBe('HTTP 404');
  });
});

describe('adminCheckError', () => {
  test('maps the two answers a token check can get from a server that cannot take uploads', () => {
    expect(adminCheckError(404)).toBe('Server is too old for uploads; update it');
    expect(adminCheckError(403)).toBe('Uploads are disabled: set ADMIN_TOKEN on the server');
  });

  test('anything else is left to the error itself', () => {
    expect(adminCheckError(401)).toBeNull();
    expect(adminCheckError(500)).toBeNull();
    expect(adminCheckError(null)).toBeNull();
  });
});

describe('uploadErrorText', () => {
  test('401 is "token rejected"; a bare 413 (a proxy cut it off) is a size message', () => {
    expect(uploadErrorText(401, null)).toBe('Admin token was rejected');
    expect(uploadErrorText(413, null)).toBe('File is larger than the server allows');
    expect(uploadErrorText(413, {})).toBe('File is larger than the server allows');
  });

  test("a 413 that carries the server's own text keeps it", () => {
    expect(uploadErrorText(413, { error: 'File too large (max 200 MB)' })).toBe('File too large (max 200 MB)');
  });

  test("uses the server's text, else the status", () => {
    expect(uploadErrorText(415, { error: 'Not audio' })).toBe('Not audio');
    expect(uploadErrorText(500, null)).toBe('HTTP 500');
    expect(uploadErrorText(500, { error: 7 })).toBe('HTTP 500');
  });
});

describe('upload limits', () => {
  test('a file over the limit is refused, one at the limit is not', () => {
    expect(isTooBig(101, 100)).toBe(true);
    expect(isTooBig(100, 100)).toBe(false);
  });

  test('an unknown or zero limit blocks nothing (the check has not run, or the server sent none)', () => {
    expect(isTooBig(10 ** 12, undefined)).toBe(false);
    expect(isTooBig(10 ** 12, 0)).toBe(false);
  });

  test('the message names the limit in whole MB', () => {
    expect(tooBigText(200 * 1048576)).toBe('Larger than the server limit (200 MB)');
    expect(tooBigText(1_500_000)).toBe('Larger than the server limit (1 MB)');
  });
});

describe('uploadFileName', () => {
  const t = { artist: 'Daft Punk', title: 'One More Time', localUri: 'file:///docs/local/abc.flac', mimeType: 'audio/flac' };

  test('"Artist - Title.ext" with the extension of the stored file', () => {
    expect(uploadFileName(t)).toBe('Daft Punk - One More Time.flac');
  });

  test('just the title when the artist is unknown or empty', () => {
    expect(uploadFileName({ ...t, artist: 'Unknown Artist' })).toBe('One More Time.flac');
    expect(uploadFileName({ ...t, artist: '' })).toBe('One More Time.flac');
  });

  test('characters a server folder or Windows share would choke on are dropped', () => {
    expect(uploadFileName({ ...t, artist: 'AC/DC', title: 'Who Made Who?' })).toBe('ACDC - Who Made Who.flac');
    expect(uploadFileName({ ...t, title: 'a\u0000b\nc:d*e' })).toBe('Daft Punk - abcde.flac');
  });

  test('a name that empties out becomes "upload"', () => {
    expect(uploadFileName({ ...t, artist: 'Unknown Artist', title: '???' })).toBe('upload.flac');
  });

  test('no extension on the file: taken from the mime type, else "audio"', () => {
    expect(uploadFileName({ ...t, localUri: 'file:///docs/local/abc', mimeType: 'audio/mpeg' })).toBe('Daft Punk - One More Time.mp3');
    expect(uploadFileName({ ...t, localUri: 'file:///docs/local/abc', mimeType: 'application/octet-stream' })).toBe(
      'Daft Punk - One More Time.audio',
    );
  });
});

describe('picked files', () => {
  test("keeps the picker's name; a missing one is built from the mime type", () => {
    expect(pickedUploadName('song.ogg', 'audio/ogg')).toBe('song.ogg');
    expect(pickedUploadName('', 'audio/mpeg')).toBe('upload.mp3');
    expect(pickedUploadName(undefined, null)).toBe('upload.audio');
  });

  test('only audio types are sent as they are', () => {
    expect(pickedUploadMime('audio/flac')).toBe('audio/flac');
    expect(pickedUploadMime('video/mp4')).toBe('application/octet-stream');
    expect(pickedUploadMime(null)).toBe('application/octet-stream');
    expect(pickedUploadMime(undefined)).toBe('application/octet-stream');
  });
});
