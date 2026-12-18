// The address and username remembered for a Navidrome / Codetta / Jellyfin login that was left (core/last-login.ts).
import { describe, expect, test } from 'bun:test';

import { nextLastLogins, parseLastLogins } from '../src/core/last-login';

describe('nextLastLogins', () => {
  const codetta = { kind: 'subsonic' as const, url: 'http://codetta:8111', user: 'demo' };

  test('leaving a Navidrome login for a Blednify server remembers its address and username', () => {
    expect(nextLastLogins({}, codetta, { kind: 'blednify', url: 'http://bl:8787' })).toEqual({ subsonic: { url: 'http://codetta:8111', user: 'demo' } });
  });

  test('saving the same kind again (a new password, another address) remembers nothing', () => {
    expect(nextLastLogins({}, codetta, { kind: 'subsonic', url: 'http://codetta:8111' })).toEqual({});
  });

  test('coming back to a kind saves it for real, so its remembered login goes', () => {
    const prev = { subsonic: { url: 'http://codetta:8111', user: 'demo' }, jellyfin: { url: 'http://jf:8096', user: 'ann' } };
    expect(nextLastLogins(prev, { kind: 'blednify', url: 'http://bl:8787', user: '' }, { kind: 'subsonic', url: 'http://codetta:8111' })).toEqual({
      jellyfin: { url: 'http://jf:8096', user: 'ann' },
    });
  });

  test('a Blednify server has no login to remember', () => {
    expect(nextLastLogins({}, { kind: 'blednify', url: 'http://bl:8787', user: '' }, { kind: 'jellyfin', url: 'http://jf:8096' })).toEqual({});
  });

  test('removing the server (empty address) forgets every remembered login', () => {
    expect(nextLastLogins({ subsonic: { url: 'http://a', user: 'b' } }, codetta, { kind: 'blednify', url: '  ' })).toEqual({});
  });

  test('a login without a username is not worth remembering', () => {
    expect(nextLastLogins({}, { kind: 'subsonic', url: 'http://x', user: '' }, { kind: 'blednify', url: 'http://bl' })).toEqual({});
  });
});

describe('parseLastLogins', () => {
  test('reads back what nextLastLogins wrote', () => {
    const v = nextLastLogins({}, { kind: 'jellyfin', url: 'http://jf:8096', user: 'ann' }, { kind: 'blednify', url: 'http://bl' });
    expect(parseLastLogins(JSON.stringify(v))).toEqual({ jellyfin: { url: 'http://jf:8096', user: 'ann' } });
  });

  test('keeps only an address and a username: a password, token or salt in the text is never passed on', () => {
    const raw = JSON.stringify({ subsonic: { url: 'http://x', user: 'u', password: 'hunter2', t: 'tok', s: 'salt' }, blednify: { url: 'http://y', user: 'z' } });
    const got = parseLastLogins(raw);
    expect(got).toEqual({ subsonic: { url: 'http://x', user: 'u' } });
    expect(JSON.stringify(got)).not.toMatch(/hunter2|tok|salt/);
  });

  test('anything unreadable is nothing', () => {
    for (const raw of [undefined, null, '', 'nope', '[]', '{"subsonic":5}', '{"subsonic":{"url":1,"user":"u"}}']) expect(parseLastLogins(raw)).toEqual({});
  });
});
