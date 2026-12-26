import { describe, expect, test } from 'bun:test';

import { davUrl, errorMessage, parseDavList, scanDiff, sourceSettings } from '../src/core/sources/storage-pure';

describe('Network storage', () => {
  const base = 'https://nas.local/dav/Music/';
  test('encodes decoded path segments once', () => {
    expect(davUrl(base, 'тест #/50%.flac')).toBe(base + '%D1%82%D0%B5%D1%81%D1%82%20%23/50%25.flac');
    expect(() => davUrl(base, '../out')).toThrow();
    expect(() => sourceSettings({
      protocol: 'dav', address: 'https://user:pass@nas.local/dav', id: 'a', name: '', user: '',
      folder: '', port: 445, share: '', allowHttp: false,
    })).toThrow('own fields');
  });

  for (const [name, prefix, parentHref, href] of [
    ['Nextcloud', 'd:', '/dav/Music/', '/dav/Music/%D0%AF%20%23%25.flac'],
    ['Apache', 'D:', '/dav/Music/', '/dav/Music/%D0%AF%20%23%25.flac'],
    ['nginx', 'dav:', 'https://nas.local/dav/Music/', 'https://nas.local/dav/Music/%D0%AF%20%23%25.flac'],
    ['rclone', '', '/dav/Music/', '/dav/Music/%D0%AF%20%23%25.flac'],
  ]) {
    test(`parses ${name}-style DAV responses`, () => {
      const tag = (name: string, body = '') => `<${prefix}${name}>${body}</${prefix}${name}>`;
      const props = (body: string, status = '200 OK') => tag('propstat', tag('prop', body) + tag('status', 'HTTP/1.1 ' + status));
      const response = (href: string, body: string) => tag('response', tag('href', href) + body);
      const file = props(tag('getcontentlength', '123') + tag('getlastmodified', 'Sat, 26 Dec 2026 12:00:00 GMT'), '200 OK');
      const children = response(parentHref, props(tag('resourcetype', tag('collection'))))
        + response(href, props(tag('getetag'), '404 Not Found') + file)
        + response('https://outside.local/dav/Music/skip', file)
        + response('/dav/Music/sub/deeper.mp3', file);
      const ns = prefix ? 'xmlns:' + prefix.slice(0, -1) : 'xmlns';
      const xml = `<${prefix}multistatus ${ns}="DAV:">${children}</${prefix}multistatus>`;
      expect(parseDavList(xml, base)).toEqual([{ name: 'Я #%.flac', size: 123, modified: 1798286400000, directory: false, etag: undefined }]);
    });
  }

  test('rejects an incomplete listing and DTD', () => {
    expect(() => parseDavList('<multistatus xmlns="DAV:"/>', base)).toThrow('invalid-dav');
    expect(() => parseDavList('<!DOCTYPE xml><multistatus xmlns="DAV:"/>', base)).toThrow('invalid-dav');
  });

  test('only adds or re-reads changed songs and only removes absent ids', () => {
    const row = (id: string, fingerprint: string) => ({ id, fingerprint });
    const before = new Map([['a', row('a', '1')], ['b', row('b', '2')], ['d', row('d', '4')]]);
    expect(scanDiff(before, [row('a', '1'), row('b', '3'), row('c', '3')])).toEqual({ changed: ['b', 'c'], removed: ['d'] });
    expect(errorMessage('auth')).toContain('password');
    expect(errorMessage('certificate')).toContain('certificate');
  });
});
