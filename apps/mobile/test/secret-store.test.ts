// Credential storage: Keystore first, plain fallback, one-time move of older plain copies (core/secret-store.ts).
import { expect, test } from 'bun:test';

import { createSecretStore, type SecretBackend } from '../src/core/secret-store';

function memory(failWith?: () => boolean): SecretBackend & { data: Map<string, string> } {
  const data = new Map<string, string>();
  const guard = () => {
    if (failWith?.()) throw new Error('keystore unavailable');
  };
  return {
    data,
    get: (k) => (guard(), data.get(k) ?? null),
    set: (k, v) => (guard(), void data.set(k, v)),
    remove: (k) => (guard(), void data.delete(k)),
  };
}

test('writes go to the keystore and never stay in plain storage', () => {
  const primary = memory();
  const plain = memory();
  const s = createSecretStore(primary, plain);
  s.set('t', 'secret');
  expect(primary.data.get('t')).toBe('secret');
  expect(plain.data.has('t')).toBe(false);
  expect(s.get('t')).toBe('secret');
});

test('a plain copy from before is moved to the keystore on first read', () => {
  const primary = memory();
  const plain = memory();
  plain.data.set('t', 'old');
  const s = createSecretStore(primary, plain);
  expect(s.get('t')).toBe('old');
  expect(primary.data.get('t')).toBe('old');
  expect(plain.data.has('t')).toBe(false);
  expect(s.get('t')).toBe('old');
});

test('a failing keystore falls back to plain storage and loses nothing', () => {
  let broken = false;
  const primary = memory(() => broken);
  const plain = memory();
  const s = createSecretStore(primary, plain);
  s.set('t', 'a');
  broken = true;
  s.set('u', 'b'); // refused by the keystore: kept in plain
  expect(plain.data.get('u')).toBe('b');
  expect(s.get('u')).toBe('b');
  plain.data.set('t', 'a'); // a read that throws goes to plain
  expect(s.get('t')).toBe('a');
  broken = false;
  expect(s.get('u')).toBe('b'); // moved once the keystore is back
  expect(primary.data.get('u')).toBe('b');
});

test('clearing removes it everywhere; empty values count as clearing', () => {
  const primary = memory();
  const plain = memory();
  const s = createSecretStore(primary, plain);
  s.set('t', 'x');
  plain.data.set('t', 'stale');
  s.set('t', null);
  expect(s.get('t')).toBeNull();
  s.set('t', 'y');
  s.set('t', '');
  expect(primary.data.has('t')).toBe(false);
  expect(plain.data.has('t')).toBe(false);
});

test('without a keystore (web) everything is plain', () => {
  const plain = memory();
  const s = createSecretStore(null, plain);
  s.set('t', 'x');
  expect(plain.data.get('t')).toBe('x');
  expect(s.get('t')).toBe('x');
  s.set('t', null);
  expect(s.get('t')).toBeNull();
});
