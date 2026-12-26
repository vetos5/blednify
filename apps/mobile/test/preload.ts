// Why the tests are set up like this (read before adding a test that mocks a module).
//
// 1. bun's `mock.module` is process-wide and outlives the test file that called it. Test files that run in the same
//    process therefore see each other's mocks: engine.test.ts, for one, replaces core/library.ts and core/settings with
//    stubs, and a later file that imports the real module gets the stub instead.
// 2. A mocked module's export NAMES are fixed by the first mock; a later `mock.module` only updates the values of those
//    names. A second mock that lists fewer exports leaves the rest as they were, and one that lists a new name has it
//    ignored for modules that already imported it. So a module that several tests mock is mocked here once with every
//    export stubbed (inert), imported once so the shape is frozen (`await import`), and each test then mocks it again
//    with the values it needs. Add a new export to the real module -> add it to its stub here, or tests break depending
//    on which file runs first.
// 3. The SQLite tests (test/db/) need the real library.ts, db.ts and migrations on real SQLite, which point 1 makes
//    impossible next to engine.test.ts. `bun run test` therefore runs two bun processes: test/ without test/db/, then
//    test/db/ alone (see package.json). A bare `bun test test/` runs everything in one process and the db tests fail
//    there; that is expected. core/db.ts also keeps the first database it opened for the whole process, so all db tests
//    share one in-memory database (test/db/sqlite-adapter.ts) and each empties the tables it uses before each test.
//    Every test file, db or not, must also pass on its own: `bun test <file>`.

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
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digest: (_: string, data: Uint8Array<ArrayBuffer>) => crypto.subtle.digest('SHA-256', data),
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
