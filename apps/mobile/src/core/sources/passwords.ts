// Android Keystore only. Network storage has no plain-text credentials to migrate.
function secureStore(): typeof import('expo-secure-store') {
  // Loading the native module is only needed when an Android user configures a share.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-secure-store');
}

const key = (id: string) => `network.password.${id}`;
export const networkPasswords = {
  get: (id: string) => secureStore().getItem(key(id)) ?? '',
  set: (id: string, password: string) => secureStore().setItemAsync(key(id), password),
  remove: (id: string) => secureStore().deleteItemAsync(key(id)),
};
