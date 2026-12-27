import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { createMMKV } from 'react-native-mmkv';

import { compactStorage, createSecretStore } from './secret-store';

// Same MMKV instance as settings.ts' `kv` (instances are shared by id); imported separately to avoid a cycle.
const mmkv = createMMKV({ id: 'blednify' });

/** Every key `secrets` holds; the stores that read them use these names. */
export const SECRET_KEYS = {
  accessToken: 'settings.accessToken',
  adminToken: 'settings.adminToken',
  subsonic: 'settings.subsonic',
  jellyfin: 'settings.jellyfin',
  listenbrainz: 'settings.listenbrainz',
  /** Opens this device's "playing now" on the server (now-playing.ts). */
  statusKey: 'settings.statusKey',
  /** Signs the home challenge (server-route.ts). */
  homeKey: 'settings.homeKey',
} as const;

/**
 * Credentials (server token, admin token, Subsonic login token, Jellyfin access token, ListenBrainz token, the server's home key): in the Android Keystore through
 * expo-secure-store, with a plain MMKV fallback (and for the web app, which has no Keystore). Older plain copies are
 * moved on first read, and once all of them are moved the MMKV file is compacted so the old bytes are gone from the
 * disk too. Reads are remembered for the life of the process (start-up reads each credential several times and every
 * read of a Keystore value is a decrypt). See core/secret-store.ts.
 */
export const secrets = createSecretStore(
  Platform.OS === 'web'
    ? null
    : {
        get: (k) => SecureStore.getItem(k),
        set: (k, v) => SecureStore.setItem(k, v),
        remove: (k) => void SecureStore.deleteItemAsync(k).catch(() => {}),
      },
  {
    get: (k) => mmkv.getString(k) ?? null,
    set: (k, v) => mmkv.set(k, v),
    remove: (k) => void mmkv.remove(k),
  },
  { keys: Object.values(SECRET_KEYS), scrub: () => compactStorage(mmkv), cache: true },
);

// Before any screen: move leftovers of older versions out of the plain file (sync, a few ms; a no-op afterwards).
secrets.migrateAll();
