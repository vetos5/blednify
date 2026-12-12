import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { createMMKV } from 'react-native-mmkv';

import { createSecretStore } from './secret-store';

// Same MMKV instance as settings.ts' `kv` (instances are shared by id); imported separately to avoid a cycle.
const mmkv = createMMKV({ id: 'blednify' });

/**
 * Credentials (server token, admin token, Subsonic login token, ListenBrainz token): in the Android Keystore through
 * expo-secure-store, with a plain MMKV fallback (and for the web app, which has no Keystore). Older plain copies are
 * moved on first read. See core/secret-store.ts.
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
);
