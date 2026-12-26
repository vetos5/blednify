import { describe, expect, test } from 'bun:test';

import { formatCode, judgePair, PAIR_MAX_FAILURES, PAIR_PAGE, pairCode, pairUrl, reachableIp, type PairSession } from '../src/ui/tv/pair-pure';

const bytes = (...values: number[]) => new Uint8Array(values);
const session: PairSession = { code: 'ABCD2345', expiresAt: 1000, failures: 0 };
const form = (more: Record<string, unknown> = {}) =>
  JSON.stringify({ code: 'abcd-2345', kind: 'blednify', url: ' http://nas:8787 ', token: ' secret ', ...more });

describe('pairing code', () => {
  test('eight letters from the readable alphabet, skipping bytes that would skew it', () => {
    expect(pairCode(bytes(255, 248, 0, 1, 2, 3, 4, 5, 6, 7))).toBe('23456789');
    expect(() => pairCode(bytes(1, 2, 3))).toThrow();
    expect(formatCode('ABCD2345')).toBe('ABCD-2345');
  });

  test('the code is in the fragment, which is never sent', () => {
    expect(pairUrl('192.168.1.5', 4321, 'ABCD2345')).toBe('http://192.168.1.5:4321/#ABCD2345');
    expect(pairUrl('192.168.1.5', 4321)).toBe('http://192.168.1.5:4321/');
  });

  test('only an address other devices can reach', () => {
    expect(reachableIp('10.0.2.16')).toBe('10.0.2.16');
    expect(reachableIp('0.0.0.0')).toBeNull();
    expect(reachableIp('127.0.0.1')).toBeNull();
    expect(reachableIp(null)).toBeNull();
  });
});

describe('what the form sends', () => {
  test('the right code with an address is taken, trimmed', () => {
    expect(judgePair(session, form(), 0)).toEqual({
      ok: true,
      fields: { kind: 'blednify', url: 'http://nas:8787', token: 'secret', user: '', password: '' },
    });
  });

  test('a wrong code counts, and too many of them renew it', () => {
    expect(judgePair(session, form({ code: 'ZZZZ9999' }), 0)).toMatchObject({ ok: false, status: 403, failures: 1, renew: false });
    expect(judgePair({ ...session, failures: PAIR_MAX_FAILURES - 1 }, form({ code: '' }), 0)).toMatchObject({ status: 410, renew: true });
  });

  test('an expired code is refused even when right', () => {
    expect(judgePair(session, form(), 1000)).toMatchObject({ ok: false, status: 410, renew: true });
  });

  test('bad bodies and missing fields are refused without counting as guesses', () => {
    for (const body of ['', 'null', '[', form({ kind: 'ftp' }), form({ url: '' }), form({ url: 'x'.repeat(501) }), form({ token: 7 })]) {
      expect(judgePair(session, body, 0)).toMatchObject({ ok: false, status: 400, failures: 0 });
    }
    expect(judgePair(session, form({ kind: 'jellyfin', user: 'me' }), 0)).toMatchObject({ status: 400 });
  });

  test('the page loads nothing from elsewhere and keeps secrets out of addresses', () => {
    expect(PAIR_PAGE).not.toMatch(/<script src|<link|@import|method=["']?get/i);
    expect(PAIR_PAGE).toContain("fetch('/pair',{method:'POST'");
    // The script is valid on its own.
    expect(() => new Function(PAIR_PAGE.split('<script>')[1]!.split('</script>')[0]!)).not.toThrow();
  });
});
