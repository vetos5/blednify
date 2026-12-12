import { mock } from 'bun:test';

import { reactNativeStub } from './rn-stub';

mock.module('react-native', () => reactNativeStub);
// Instantiate it now: the export names are fixed here (see rn-stub.ts), before any test file mocks it with fewer.
await import('react-native');
