// Where credentials live, as pure logic (no native imports) so it is unit-tested (test/secret-store.test.ts).
// The wiring to the Android Keystore (expo-secure-store) is core/secrets.ts.

export type SecretBackend = {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
};

/**
 * Reads and writes secrets in `primary` (the Keystore) and falls back to `plain` (MMKV) whenever the primary
 * can't be used, so a Keystore that fails never signs the user out:
 * - a value still in `plain` from before secrets moved is copied to `primary` on first read, then removed from `plain`;
 * - a write that `primary` refuses is kept in `plain` instead;
 * - without a `primary` (the web app) everything stays in `plain`.
 */
export function createSecretStore(primary: SecretBackend | null, plain: SecretBackend) {
  function get(key: string): string | null {
    if (primary) {
      try {
        const v = primary.get(key);
        if (v) return v;
      } catch {
        return plain.get(key);
      }
      const old = plain.get(key);
      if (old) {
        try {
          primary.set(key, old);
          plain.remove(key);
        } catch {
          // Keep it in plain storage; the next read tries again.
        }
      }
      return old;
    }
    return plain.get(key);
  }

  function set(key: string, value: string | null): void {
    if (!value) {
      try {
        primary?.remove(key);
      } catch {
        // Nothing stored there that could be read back anyway.
      }
      plain.remove(key);
      return;
    }
    if (primary) {
      try {
        primary.set(key, value);
        plain.remove(key);
        return;
      } catch {
        // Fall through: better stored unencrypted than lost.
      }
    }
    plain.set(key, value);
  }

  return { get, set };
}
