// Credential storage: Keystore first, plain fallback, one-time move of older plain copies (core/secret-store.ts).
import { expect, test } from 'bun:test';

import { compactStorage, createSecretStore, type SecretBackend } from '../src/core/secret-store';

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

const KEYS = ['a', 'b', 'c'] as const;

function withScrub(primary: SecretBackend | null, plain: SecretBackend) {
  const calls: string[][] = [];
  const store = createSecretStore(primary, plain, {
    keys: KEYS,
    // What was still in plain storage when the scrub ran.
    scrub: () => calls.push(KEYS.filter((k) => plain.get(k) !== null)),
  });
  return { store, calls };
}

test('startup moves every secret, then compacts exactly once, with nothing left in plain storage', () => {
  const primary = memory();
  const plain = memory();
  plain.data.set('a', '1');
  plain.data.set('c', '3');
  const { store, calls } = withScrub(primary, plain);
  store.migrateAll();
  expect(primary.data.get('a')).toBe('1');
  expect(primary.data.get('c')).toBe('3');
  expect(calls).toEqual([[]]);
  store.migrateAll();
  store.get('a');
  store.set('b', 'x');
  store.migrateAll();
  expect(calls.length).toBe(1);
});

test('no compaction while the keystore leaves a secret in plain storage, then once when it recovers', () => {
  let broken = true;
  const primary = memory(() => broken);
  const plain = memory();
  plain.data.set('a', '1');
  plain.data.set('b', '2');
  const { store, calls } = withScrub(primary, plain);
  store.migrateAll();
  expect(calls.length).toBe(0);
  expect(plain.data.get('a')).toBe('1');
  broken = false;
  store.migrateAll();
  expect(calls).toEqual([[]]);
  expect(primary.data.get('b')).toBe('2');
});

test('no compaction when no plain secret ever existed (fresh install) or on the web', () => {
  const fresh = withScrub(memory(), memory());
  fresh.store.set('a', 'x');
  fresh.store.migrateAll();
  expect(fresh.calls.length).toBe(0);

  const plain = memory();
  plain.data.set('a', '1');
  const web = withScrub(null, plain);
  web.store.migrateAll();
  expect(web.calls.length).toBe(0);
  expect(plain.data.get('a')).toBe('1');
});

test('a compaction that fails stays pending and is tried again at the next start', () => {
  const primary = memory();
  const plain = memory();
  plain.data.set('a', '1');
  let fail = true;
  let runs = 0;
  const options = {
    keys: KEYS,
    scrub: () => {
      runs++;
      if (fail) throw new Error('disk full');
    },
  };
  createSecretStore(primary, plain, options).migrateAll();
  expect(runs).toBe(1);
  fail = false;
  createSecretStore(primary, plain, options).migrateAll(); // next start: a new store over the same storage
  expect(runs).toBe(2);
  createSecretStore(primary, plain, options).migrateAll();
  expect(runs).toBe(2);
});

test('signing out or replacing a secret that sat in plain storage schedules a compaction for the next start', () => {
  const primary = memory();
  const plain = memory();
  const { store, calls } = withScrub(primary, plain);
  plain.data.set('a', 'fallback'); // written while the keystore was refusing
  store.set('a', 'new');
  expect(calls.length).toBe(0); // never mid-session
  store.migrateAll();
  expect(calls.length).toBe(1);
});

function fakeStorage(byteSize: number, failPad = false) {
  const log: string[] = [];
  return {
    log,
    storage: {
      byteSize,
      trim: () => void log.push('trim'),
      set: (key: string, value: ArrayBuffer) => {
        log.push(`set ${key} ${value.byteLength}`);
        if (failPad) throw new Error('no space');
      },
      remove: (key: string) => void log.push(`remove ${key}`),
    },
  };
}

test('compactStorage trims, overwrites the whole file with a throwaway value, removes it and trims again', () => {
  const { log, storage } = fakeStorage(131072);
  compactStorage(storage);
  expect(log).toEqual(['trim', 'set secrets.scrubPad 131072', 'remove secrets.scrubPad', 'trim']);
});

test('compactStorage removes the throwaway value even when writing it fails', () => {
  const { log, storage } = fakeStorage(4096, true);
  expect(() => compactStorage(storage)).toThrow('no space');
  expect(log).toEqual(['trim', 'set secrets.scrubPad 4096', 'remove secrets.scrubPad']);
});

test('compactStorage only trims a file too big to pad', () => {
  const { log, storage } = fakeStorage(200 * 1024 * 1024);
  compactStorage(storage);
  expect(log).toEqual(['trim', 'trim']);
});

function counting(backend: SecretBackend & { data: Map<string, string> }) {
  const reads: string[] = [];
  return { reads, backend: { ...backend, get: (k: string) => (reads.push(k), backend.get(k)) } };
}

test('with the cache on, a credential is read from the keystore once until it is written', () => {
  const primary = memory();
  primary.data.set('t', 'one');
  const { reads, backend } = counting(primary);
  const s = createSecretStore(backend, memory(), { keys: ['t'], scrub: () => {}, cache: true });
  expect(s.get('t')).toBe('one');
  expect(s.get('t')).toBe('one');
  expect(reads).toEqual(['t']);
  s.set('t', 'two');
  expect(s.get('t')).toBe('two');
  s.set('t', null);
  expect(s.get('t')).toBeNull();
  expect(s.get('t')).toBeNull();
  expect(reads).toEqual(['t', 't', 't']);
});

test('with the cache on, a missing credential is remembered as missing', () => {
  const { reads, backend } = counting(memory());
  const s = createSecretStore(backend, memory(), { keys: ['t'], scrub: () => {}, cache: true });
  expect(s.get('t')).toBeNull();
  expect(s.get('t')).toBeNull();
  expect(reads).toEqual(['t']);
});

test('with the cache on, an answer that came from the fallback because the keystore threw is not remembered', () => {
  let broken = true;
  const primary = memory(() => broken);
  const plain = memory();
  plain.data.set('t', 'plain');
  const s = createSecretStore(primary, plain, { keys: ['t'], scrub: () => {}, cache: true });
  expect(s.get('t')).toBe('plain');
  broken = false;
  expect(s.get('t')).toBe('plain'); // asks the keystore again and moves the copy
  expect(primary.data.get('t')).toBe('plain');
  expect(plain.data.has('t')).toBe(false);
});

test('the migration at start-up still moves every plain copy with the cache on', () => {
  const primary = memory();
  const plain = memory();
  plain.data.set('a', '1');
  plain.data.set('b', '2');
  let scrubbed = 0;
  const s = createSecretStore(primary, plain, { keys: ['a', 'b'], scrub: () => void scrubbed++, cache: true });
  s.migrateAll();
  expect(primary.data.get('a')).toBe('1');
  expect(primary.data.get('b')).toBe('2');
  expect(plain.data.has('a') || plain.data.has('b')).toBe(false);
  expect(scrubbed).toBe(1);
});
