// What Save does on Settings > Server (ui/settings/save-plan.ts). The point: an empty token is a valid Blednify save (open
// servers need none), and Save uses exactly the values it is given, so the caller can pass the fields' latest text.
import { describe, expect, test } from 'bun:test';

import { fieldsOnKindChange, loginIncomplete, planSave } from '../src/ui/settings/save-plan';

const base = { url: 'https://music.example.com', urlProblem: null, kind: 'blednify' as const, token: '', user: '', password: '', saved: null };

describe('planSave: Blednify server', () => {
  test('an empty token is saved as it is (open servers need none)', () => {
    expect(planSave(base)).toEqual({ type: 'blednify', url: 'https://music.example.com', token: '' });
  });

  test('saves the token it is given, untrimmed (the caller trims what it keeps)', () => {
    expect(planSave({ ...base, token: ' secret ' })).toEqual({ type: 'blednify', url: 'https://music.example.com', token: ' secret ' });
  });

  test('an empty address removes the server (offline mode), whatever the token', () => {
    expect(planSave({ ...base, url: '', token: 'x' })).toEqual({ type: 'blednify', url: '', token: 'x' });
  });

  test('an address that cannot work is an error and nothing is saved', () => {
    expect(planSave({ ...base, urlProblem: 'Use http:// or https://' })).toEqual({ type: 'error', message: 'Use http:// or https://' });
  });

  test('a problem with an empty address is ignored (nothing to check)', () => {
    expect(planSave({ ...base, url: '', urlProblem: 'x' })).toEqual({ type: 'blednify', url: '', token: '' });
  });
});

for (const kind of ['subsonic', 'jellyfin'] as const) describe(`planSave: ${kind} server`, () => {
  const sub = { ...base, kind, user: 'demo' };

  test('a new password is checked against the server before it is saved', () => {
    expect(planSave({ ...sub, password: 'pw' })).toEqual({ type: 'login-test' });
    expect(planSave({ ...sub, password: 'pw', saved: { user: 'other' } })).toEqual({ type: 'login-test' });
  });

  test('the saved login is kept when only the address changed (same user, no new password)', () => {
    expect(planSave({ ...sub, saved: { user: 'demo' } })).toEqual({ type: 'login-keep' });
    expect(planSave({ ...sub, user: ' demo ', saved: { user: 'demo' } })).toEqual({ type: 'login-keep' });
  });

  test('typing a password for the saved user checks it again', () => {
    expect(planSave({ ...sub, password: 'new', saved: { user: 'demo' } })).toEqual({ type: 'login-test' });
  });

  test('a different user needs its password', () => {
    expect(planSave({ ...sub, user: 'other', saved: { user: 'demo' } })).toEqual({
      type: 'error',
      message: 'Enter the username and password for this server',
    });
  });

  test('no login at all is an error', () => {
    const missing = { type: 'error', message: 'Enter the username and password for this server' };
    expect(planSave(sub)).toEqual(missing);
    expect(planSave({ ...sub, user: '  ', password: 'pw' })).toEqual(missing);
  });

  test('the token field is never used for a Subsonic server', () => {
    expect(planSave({ ...sub, token: 'ignored', password: 'pw' })).toEqual({ type: 'login-test' });
  });

  test('an empty address on the Subsonic form removes the server like on the Blednify form', () => {
    expect(planSave({ ...sub, url: '' })).toEqual({ type: 'blednify', url: '', token: '' });
  });

  test('a bad address is reported before the login is looked at', () => {
    expect(planSave({ ...sub, urlProblem: 'bad' })).toEqual({ type: 'error', message: 'bad' });
  });
});

describe('loginIncomplete: Save stays off until a Navidrome / Jellyfin address has its login', () => {
  const nd = { ...base, kind: 'subsonic' as const };
  test('empty username and password: incomplete', () => {
    expect(loginIncomplete(nd)).toBe(true);
  });
  test('a username without a password (nothing saved): incomplete', () => {
    expect(loginIncomplete({ ...nd, user: 'ann' })).toBe(true);
  });
  test('both filled: complete', () => {
    expect(loginIncomplete({ ...nd, user: 'ann', password: 'pw' })).toBe(false);
  });
  test('the saved login with an empty password (only the address changed): complete', () => {
    expect(loginIncomplete({ ...nd, user: 'ann', saved: { user: 'ann' } })).toBe(false);
  });
  test('a different username than the saved one needs a password: incomplete', () => {
    expect(loginIncomplete({ ...nd, user: 'bob', saved: { user: 'ann' } })).toBe(true);
  });
  test('a Blednify server or an empty address is never incomplete', () => {
    expect(loginIncomplete(base)).toBe(false);
    expect(loginIncomplete({ ...nd, url: '' })).toBe(false);
  });
});

describe('fieldsOnKindChange: the saved server\'s address and username show on its own type\'s tab only', () => {
  const saved = { kind: 'subsonic' as const, url: 'http://nd:4533', user: 'ann' };
  const change = (from: 'blednify' | 'subsonic' | 'jellyfin', to: 'blednify' | 'subsonic' | 'jellyfin', url: string, user: string) =>
    fieldsOnKindChange({ from, to, url, user, saved });

  test('away from the saved type the address and username are empty, back on it they are the saved ones', () => {
    expect(change('subsonic', 'jellyfin', 'http://nd:4533', 'ann')).toEqual({ url: '', user: '' });
    expect(change('jellyfin', 'subsonic', '', '')).toEqual({ url: 'http://nd:4533', user: 'ann' });
    expect(change('blednify', 'subsonic', '', '')).toEqual({ url: 'http://nd:4533', user: 'ann' });
  });

  test('between two other types nothing is carried over', () => {
    expect(change('blednify', 'jellyfin', '', '')).toEqual({ url: '', user: '' });
  });

  test('opening Settings on another type than the saved one (Use Jellyfin) starts without the saved server\'s address', () => {
    expect(change('subsonic', 'jellyfin', 'http://nd:4533', 'ann')).toEqual({ url: '', user: '' });
    expect(fieldsOnKindChange({ from: 'blednify', to: 'jellyfin', url: 'http://bl:8787', user: '', saved: { kind: 'blednify', url: 'http://bl:8787', user: '' } })).toEqual({ url: '', user: '' });
  });

  test('text typed by hand stays on any tab, the username compared trimmed', () => {
    expect(change('jellyfin', 'subsonic', 'http://jf:8096', 'bob')).toEqual({ url: 'http://jf:8096', user: 'bob' });
    expect(change('subsonic', 'jellyfin', 'http://other:1', 'ann ')).toEqual({ url: 'http://other:1', user: '' });
  });

  test('with no server saved yet (a Blednify one with no address) every tab starts empty', () => {
    const none = { kind: 'blednify' as const, url: '', user: '' };
    expect(fieldsOnKindChange({ from: 'blednify', to: 'jellyfin', url: '', user: '', saved: none })).toEqual({ url: '', user: '' });
  });
});

describe('fieldsOnKindChange: a left Navidrome / Codetta login comes back on its own tab', () => {
  const saved = { kind: 'blednify' as const, url: 'http://bl:8787', user: '', last: { subsonic: { url: 'http://codetta:8111', user: 'demo' } } };

  test('Codetta -> Blednify -> Codetta: the Subsonic tab has the address and username again (the password is typed again)', () => {
    expect(fieldsOnKindChange({ from: 'blednify', to: 'subsonic', url: 'http://bl:8787', user: '', saved })).toEqual({ url: 'http://codetta:8111', user: 'demo' });
    // And back: the fields hold what the Subsonic tab showed untouched, so Blednify's own address returns.
    expect(fieldsOnKindChange({ from: 'subsonic', to: 'blednify', url: 'http://codetta:8111', user: 'demo', saved })).toEqual({ url: 'http://bl:8787', user: '' });
  });

  test('opening Settings with "Use Navidrome" lands on the remembered login too', () => {
    expect(fieldsOnKindChange({ from: 'blednify', to: 'subsonic', url: 'http://bl:8787', user: '', saved })).toEqual({ url: 'http://codetta:8111', user: 'demo' });
  });

  test('a different kind\'s address does not carry over: the Jellyfin tab stays empty', () => {
    expect(fieldsOnKindChange({ from: 'blednify', to: 'jellyfin', url: 'http://bl:8787', user: '', saved })).toEqual({ url: '', user: '' });
    expect(fieldsOnKindChange({ from: 'subsonic', to: 'jellyfin', url: 'http://codetta:8111', user: 'demo', saved })).toEqual({ url: '', user: '' });
  });

  test('the saved login wins over a remembered one of the same type', () => {
    const now = { kind: 'subsonic' as const, url: 'http://nd:4533', user: 'ann', last: { subsonic: { url: 'http://old:1', user: 'x' } } };
    expect(fieldsOnKindChange({ from: 'blednify', to: 'subsonic', url: '', user: '', saved: now })).toEqual({ url: 'http://nd:4533', user: 'ann' });
  });
});

