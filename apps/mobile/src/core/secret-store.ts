// Where credentials live, as pure logic (no native imports) so it is unit-tested (test/secret-store.test.ts).
// The wiring to the Android Keystore (expo-secure-store) is core/secrets.ts.

export type SecretBackend = {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
};

/** What `compactStorage` needs from an MMKV instance. */
export type CompactableStorage = {
  /** Size of the storage file in bytes. */
  readonly byteSize: number;
  set(key: string, value: ArrayBuffer): void;
  remove(key: string): boolean | void;
  trim(): void;
};

/** Marker value in the plain storage: a plain copy of a secret was dropped and its bytes may still be in the file. */
const SCRUB_PENDING_KEY = 'secrets.scrubPending';
const SCRUB_PAD_KEY = 'secrets.scrubPad';
/** Above this the padding would cost more memory than it is worth; the file is only trimmed then. */
const MAX_PAD_BYTES = 64 * 1024 * 1024;

/**
 * Makes MMKV forget values that were removed from it. MMKV is append-only: `remove` writes a tombstone and leaves the
 * old bytes in the file, and `trim()` only compacts the live part (checked against MMKV 2.4: bytes behind the new end
 * of the data stay where they were). So: compact, then append a zero-filled value as big as the whole file (which
 * overwrites everything behind the data), remove it and compact again. Only ordinary MMKV writes, each valid on its
 * own, so an app that dies half-way loses nothing.
 */
export function compactStorage(storage: CompactableStorage): void {
  storage.trim();
  const size = storage.byteSize;
  if (size > 0 && size <= MAX_PAD_BYTES) {
    try {
      storage.set(SCRUB_PAD_KEY, new ArrayBuffer(size));
    } finally {
      storage.remove(SCRUB_PAD_KEY);
    }
  }
  storage.trim();
}

export type SecretStoreOptions = {
  /** Every key that holds a secret: `migrateAll` moves all of them, and the scrub waits until none is left in `plain`. */
  keys: readonly string[];
  /** Removes the bytes of dropped plain copies from the storage behind `plain` (see `compactStorage`). */
  scrub: () => void;
  /**
   * Remember what `get` returned, until the next `set` of that key. Every read of a Keystore value is a decrypt on the
   * calling thread (and start-up reads each credential a few times), so this makes the later ones free. Off by default:
   * it assumes nothing but this store writes to the two backends. A read that fell back to `plain` because the
   * Keystore threw is not remembered, so the next one tries the Keystore again.
   */
  cache?: boolean;
};

/**
 * Reads and writes secrets in `primary` (the Keystore) and falls back to `plain` (MMKV) whenever the primary
 * can't be used, so a Keystore that fails never signs the user out:
 * - a value still in `plain` from before secrets moved is copied to `primary` on first read, then removed from `plain`;
 * - a write that `primary` refuses is kept in `plain` instead;
 * - without a `primary` (the web app) everything stays in `plain`.
 */
export function createSecretStore(primary: SecretBackend | null, plain: SecretBackend, options?: SecretStoreOptions) {
  /** Removes a plain copy and, when there was one, notes that its bytes may still be in the file. */
  function dropPlain(key: string): void {
    if (plain.get(key) === null) return;
    plain.remove(key);
    plain.set(SCRUB_PENDING_KEY, '1');
  }

  const remembered = options?.cache ? new Map<string, string | null>() : null;

  function get(key: string): string | null {
    if (remembered?.has(key)) return remembered.get(key) ?? null;
    const stable = { ok: true };
    const value = read(key, stable);
    if (stable.ok) remembered?.set(key, value);
    return value;
  }

  /** `stable.ok` goes false when the answer came from the fallback because the Keystore threw. */
  function read(key: string, stable: { ok: boolean }): string | null {
    if (primary) {
      let v: string | null;
      try {
        v = primary.get(key);
      } catch {
        stable.ok = false;
        return plain.get(key);
      }
      if (v) {
        dropPlain(key); // the Keystore copy wins; a plain one left over is dropped
        return v;
      }
      const old = plain.get(key);
      if (old) {
        try {
          primary.set(key, old);
          dropPlain(key);
        } catch {
          // Keep it in plain storage; the next read tries again.
          stable.ok = false;
        }
      }
      return old;
    }
    return plain.get(key);
  }

  function set(key: string, value: string | null): void {
    remembered?.delete(key);
    if (!value) {
      try {
        primary?.remove(key);
      } catch {
        // Nothing stored there that could be read back anyway.
      }
      dropPlain(key);
      return;
    }
    if (primary) {
      try {
        primary.set(key, value);
        dropPlain(key);
        return;
      } catch {
        // Fall through: better stored unencrypted than lost.
      }
    }
    plain.set(key, value);
  }

  /**
   * At startup: moves every secret out of `plain`, then, if plain copies were dropped since the last scrub and no
   * secret is left in `plain`, runs `options.scrub` once. A scrub that fails stays pending for the next start.
   */
  function migrateAll(): void {
    if (!primary || !options) return;
    for (const key of options.keys) get(key);
    if (plain.get(SCRUB_PENDING_KEY) === null) return;
    if (options.keys.some((key) => plain.get(key) !== null)) return;
    try {
      options.scrub();
    } catch {
      return;
    }
    plain.remove(SCRUB_PENDING_KEY);
  }

  return { get, set, migrateAll };
}
