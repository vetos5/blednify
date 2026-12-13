import { mock } from 'bun:test';

import { reactNativeStub } from './rn-stub';

// React Native's bundler defines __DEV__; under bun nothing does. CI's fresh install reaches expo's
// async-require setup (it reads __DEV__ at import), so define it like a release build.
(globalThis as { __DEV__?: boolean }).__DEV__ ??= false;

mock.module('react-native', () => reactNativeStub);
// Instantiate it now: the export names are fixed here (see rn-stub.ts), before any test file mocks it with fewer.
await import('react-native');

// Same for expo-crypto: the library-sync test needs getRandomBytes, migrations.test only mocks randomUUID.
mock.module('expo-crypto', () => ({
  randomUUID: () => '00000000-0000-4000-8000-000000000000',
  getRandomBytes: (n: number) => crypto.getRandomValues(new Uint8Array(n)),
}));
await import('expo-crypto');

// Core modules that several tests mock with just the exports they need. A mocked module's export names are fixed by
// the first mock, so these carry every export (inert); a test then mocks the module again with what it uses.
mock.module('../src/core/lib-index', () => ({
  libIndex: {
    getState: () => ({ ready: true, liked: new Set(), downloads: new Map() }),
    setState: () => {},
    subscribe: () => () => {},
  },
  loadLibIndex: async () => {},
  loadLibIndexAgain: async () => {},
  setLiked: () => {},
  setDownload: () => {},
  setDownloads: () => {},
}));
mock.module('../src/core/query-client', () => ({
  queryClient: { getQueryData: () => undefined, invalidateQueries: () => Promise.resolve() },
  libKeys: {
    all: ['lib'],
    local: ['lib', 'local'],
    likes: ['lib', 'likes'],
    recents: ['lib', 'recents'],
    playlists: ['lib', 'playlists'],
    playlist: (id: string) => ['lib', 'playlist', id],
    album: (origin: string, id: string) => ['lib', 'album', origin, id],
    artist: (origin: string, id: string) => ['lib', 'artist', origin, id],
    search: (q: string) => ['lib', 'search', q],
  },
  onInvalidate: () => () => {},
  invalidate: () => {},
}));
mock.module('../src/core/paths', () => ({
  DIRS: { local: 'local', art: 'art', music: 'music' },
  docUri: () => '',
  absUri: (rel: string | null) => (rel ? `file:///docs/${rel}` : null),
  relUri: (abs: string | null) => (abs ? abs.replace('file:///docs/', '') : null),
  ensureDir: () => {},
  fileAt: () => ({}),
  deleteQuietly: () => {},
}));
await import('../src/core/lib-index');
await import('../src/core/query-client');
await import('../src/core/paths');
