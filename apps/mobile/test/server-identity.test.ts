// A Subsonic server and login get a short stable identity (hash of address + username). Rows saved under it are hidden
// on another Subsonic server that makes ids of the same shape. The identity never holds the password, token or salt.
import { describe, expect, mock, test } from 'bun:test';

import type { AppTrack } from '../src/core/types';

let kind: 'blednify' | 'subsonic' | 'jellyfin' = 'subsonic';
let base = 'https://nav.example.com';
let user = 'demo';
let secret = { t: 'token-1', s: 'salt-1' };
mock.module('../src/core/settings', () => ({
  getServerBase: () => base,
  getSubsonic: () => (kind === 'subsonic' ? { user, ...secret } : null),
  getJellyfin: () => null,
  isBlednifyServer: () => kind === 'blednify',
  remoteUserOf: () => '',
  getJellyfinDeviceId: () => 'test-device',
  useServerBase: () => base,
  normalizeServerUrl: (u: string) => u,
  settingsStore: { getState: () => ({ serverUrl: base, accessToken: '', serverKind: kind }), subscribe: () => () => {} },
  kv: { getString: () => undefined, getNumber: () => undefined, set: () => {}, remove: () => {} },
}));

const { currentSubsonicIdentity, identityOfSettings, subsonicIdentity } = await import('../src/core/server-identity');
const { rowFitsServer, albumFitsServer } = await import('../src/core/cover-ids');
const { serverStampOf, toStorable } = await import('../src/core/tracks');

const NAV_ID = 'Xk3vQ9mZpL2nR8tY5wB7cD';
const song = (id: string, srv?: string): AppTrack =>
  ({ key: `r:${id}`, id, origin: 'remote', title: id, artist: 'A', album: 'B', albumId: 'al', artistId: 'ar', durationMs: 1, trackNumber: null, discNumber: null, year: null, genre: null, mimeType: 'audio/mpeg', sizeBytes: 1, artworkUri: null, streamUri: '', localUri: null, addedAt: '', ...(srv ? { srv } : null) }) as AppTrack;

describe('subsonicIdentity', () => {
  test('is stable, and differs by address and by username', () => {
    const a = subsonicIdentity('https://nav.example.com', 'demo');
    expect(a).toBe(subsonicIdentity('https://nav.example.com', 'demo'));
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(subsonicIdentity('https://codetta.example.com', 'demo')).not.toBe(a);
    expect(subsonicIdentity('https://nav.example.com', 'other')).not.toBe(a);
  });

  test('ignores a trailing slash, the case of the host and of the username, not of the path', () => {
    const a = subsonicIdentity('https://nav.example.com/music', 'Demo');
    expect(subsonicIdentity('HTTPS://Nav.Example.com/music/', ' demo ')).toBe(a);
    expect(subsonicIdentity('https://nav.example.com/Music', 'demo')).not.toBe(a);
  });

  test('never depends on the password, token or salt', () => {
    kind = 'subsonic';
    const a = currentSubsonicIdentity();
    secret = { t: 'another-token', s: 'another-salt' };
    expect(currentSubsonicIdentity()).toBe(a);
    expect(a).toBe(subsonicIdentity(base, user));
    expect(a).not.toContain('token');
  });

  test('exists only for a Subsonic login', () => {
    kind = 'blednify';
    expect(currentSubsonicIdentity()).toBeNull();
    kind = 'jellyfin';
    expect(currentSubsonicIdentity()).toBeNull();
    kind = 'subsonic';
    expect(identityOfSettings({ serverKind: 'subsonic', serverUrl: 'https://nav.example.com/', subsonic: { user: 'demo' } })).toBe(subsonicIdentity('https://nav.example.com', 'demo'));
    expect(identityOfSettings({ serverKind: 'jellyfin', serverUrl: base, subsonic: null })).toBeNull();
  });
});

describe('the stamp a saved row gets', () => {
  test('a server song is stamped with the saved login; one that already has a stamp keeps it', () => {
    kind = 'subsonic';
    const me = subsonicIdentity(base, user);
    expect(serverStampOf(song(NAV_ID))).toBe(me);
    expect(serverStampOf(song(NAV_ID, 'other-login'))).toBe('other-login');
    expect(toStorable(song(NAV_ID)).srv).toBe(me);
  });

  test('an id of another kind of server, or any song on the other kinds, gets none', () => {
    kind = 'subsonic';
    expect(serverStampOf(song('f'.repeat(32)))).toBeUndefined();
    kind = 'jellyfin';
    expect('srv' in toStorable(song('f'.repeat(32)))).toBe(false);
    kind = 'blednify';
    expect('srv' in toStorable(song('0123456789abcdef'))).toBe(false);
  });

  test('a song on the phone is never stamped', () => {
    kind = 'subsonic';
    expect(serverStampOf({ ...song('abc'), origin: 'local', key: 'l:abc' })).toBeUndefined();
  });
});

describe('which saved rows fit the saved server', () => {
  const ME = 'login-a';
  const OTHER = 'login-b';

  test('a stamped row fits only its own Subsonic login, however its id is shaped', () => {
    expect(rowFitsServer('subsonic', song(NAV_ID, ME), false, ME)).toBe(true);
    expect(rowFitsServer('subsonic', song(NAV_ID, OTHER), false, ME)).toBe(false);
    expect(rowFitsServer('blednify', song(NAV_ID, ME), false)).toBe(false);
    expect(rowFitsServer('jellyfin', song(NAV_ID, ME), false)).toBe(false);
  });

  test('an unstamped row is judged by its id, as before', () => {
    expect(rowFitsServer('subsonic', song(NAV_ID), false, ME)).toBe(true);
    expect(rowFitsServer('subsonic', song('f'.repeat(32)), false, ME)).toBe(false);
    expect(rowFitsServer('blednify', song('0123456789abcdef'), false)).toBe(true);
    expect(rowFitsServer('jellyfin', song('f'.repeat(32)), false)).toBe(true);
  });

  test('a song on the phone and a finished download always fit', () => {
    expect(rowFitsServer('subsonic', { ...song('abc'), origin: 'local' }, false, ME)).toBe(true);
    expect(rowFitsServer('subsonic', song(NAV_ID, OTHER), true, ME)).toBe(true);
  });

  test('an album tile of another login is left out (the car)', () => {
    expect(albumFitsServer('subsonic', { origin: 'remote', albumId: 'al-x', srv: OTHER }, ME)).toBe(false);
    expect(albumFitsServer('subsonic', { origin: 'remote', albumId: 'al-x', srv: ME }, ME)).toBe(true);
    expect(albumFitsServer('subsonic', { origin: 'remote', albumId: 'al-x' }, ME)).toBe(true);
    expect(albumFitsServer('subsonic', { origin: 'local', albumId: 'l:x', srv: OTHER }, ME)).toBe(true);
  });
});
