import { mock } from 'bun:test';

import { reactNativeStub } from './rn-stub';

mock.module('react-native', () => reactNativeStub);
// Instantiate it now: the export names are fixed here (see rn-stub.ts), before any test file mocks it with fewer.
await import('react-native');

// Same for expo-crypto: the library-sync test needs getRandomBytes, migrations.test only mocks randomUUID.
mock.module('expo-crypto', () => ({
  randomUUID: () => '00000000-0000-4000-8000-000000000000',
  getRandomBytes: (n: number) => crypto.getRandomValues(new Uint8Array(n)),
}));
await import('expo-crypto');
