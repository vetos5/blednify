// Theme persistence: what is written to storage, and that an old install's stored theme survives the upgrade.
import { beforeEach, describe, expect, mock, test } from 'bun:test';

const disk = new Map<string, string>();
mock.module('react-native-mmkv', () => ({
  createMMKV: () => ({
    getString: (k: string) => disk.get(k),
    getBoolean: () => undefined,
    set: (k: string, v: unknown) => void disk.set(k, String(v)),
    remove: (k: string) => void disk.delete(k),
  }),
}));
// settings.ts reads credentials through core/secrets.ts (expo-secure-store, a native module).
mock.module('expo-secure-store', () => ({
  getItem: () => null,
  setItem: () => {},
  deleteItemAsync: () => Promise.resolve(),
}));
// Same shape as test/theme.test.ts: bun's module mocks leak across files, so every stub of react-native must carry
// what any later importer of src/ui/theme needs.
mock.module('react-native', () => ({
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o.android ?? o.default },
  StyleSheet: { create: <T>(s: T) => s, hairlineWidth: 1, absoluteFillObject: {} },
}));
// invalidate, libKeys, onInvalidate: the export names of a mocked module are fixed by its first mock (library-sync.test.ts).
mock.module('../src/core/query-client', () => ({
  queryClient: { invalidateQueries: () => Promise.resolve() },
  invalidate: () => {},
  onInvalidate: () => () => {},
  libKeys: { all: ['lib'], likes: ['lib', 'likes'], playlists: ['lib', 'playlists'], playlist: (id: string) => ['lib', 'playlist', id] },
}));

const KEY = 'settings.theme.v1';
const settings = await import('../src/core/settings?theme-store');
const { themeStore, setThemePref, addUserTheme, updateUserTheme, deleteUserTheme } = settings;
const stored = () => JSON.parse(disk.get(KEY) ?? 'null');

const reset = () => {
  disk.clear();
  themeStore.setState({ preset: 'blednify', accent: null, background: null, backdrop: null, custom: [], v: 2 }, true);
};

describe('theme store', () => {
  beforeEach(reset);

  test('an install from before user themes loads its stored theme unchanged', async () => {
    disk.set(KEY, JSON.stringify({ preset: 'amethyst', accent: '#F472B6', background: null }));
    // A fresh module instance reads storage the way app start does.
    const fresh = await import('../src/core/settings?old-install');
    expect(fresh.themeStore.getState()).toEqual({ preset: 'amethyst', accent: '#F472B6', background: null, backdrop: null, custom: [], v: 2 });
  });

  test('writes are versioned and keep the old fields', () => {
    setThemePref({ preset: 'ocean', accent: '#22D3EE' });
    expect(stored()).toEqual({ preset: 'ocean', accent: '#22D3EE', background: null, backdrop: null, custom: [], v: 2 });
  });

  test('addUserTheme saves, selects, and clears loose tweaks', () => {
    setThemePref({ accent: '#22D3EE', background: '#000000', backdrop: 'glow' });
    const t = addUserTheme({ name: '  Dusk  ', bg: '#101820', accent: '#FEE715', backdrop: 'stars' });
    expect(t).toMatchObject({ name: 'Dusk', bg: '#101820', accent: '#FEE715', backdrop: 'stars' });
    expect(t?.id.startsWith('user:')).toBe(true);
    expect(stored()).toMatchObject({ preset: t?.id, accent: null, background: null, backdrop: null, custom: [t] });
  });

  test('a blank name or a full list saves nothing', () => {
    expect(addUserTheme({ name: '   ', bg: '#101820', accent: '#FEE715', backdrop: 'none' })).toBeNull();
    for (let i = 0; i < 24; i++) addUserTheme({ name: `T${i}`, bg: '#101820', accent: '#FEE715', backdrop: 'none' });
    expect(addUserTheme({ name: 'one more', bg: '#101820', accent: '#FEE715', backdrop: 'none' })).toBeNull();
    expect(themeStore.getState().custom).toHaveLength(24);
  });

  test('rename keeps the colors; a blank rename is ignored', () => {
    const t = addUserTheme({ name: 'Dusk', bg: '#101820', accent: '#FEE715', backdrop: 'none' })!;
    updateUserTheme(t.id, { name: 'Dawn' });
    updateUserTheme(t.id, { name: '  ' });
    expect(stored().custom).toEqual([{ ...t, name: 'Dawn' }]);
  });

  test('updating the active theme folds its tweaks in', () => {
    const t = addUserTheme({ name: 'Dusk', bg: '#101820', accent: '#FEE715', backdrop: 'none' })!;
    setThemePref({ accent: '#22D3EE' });
    updateUserTheme(t.id, { bg: '#101820', accent: '#22D3EE', backdrop: 'none' });
    expect(stored()).toMatchObject({ preset: t.id, accent: null, background: null, custom: [{ ...t, accent: '#22D3EE' }] });
  });

  test('deleting the active theme returns to the default look; deleting another leaves the selection', () => {
    const a = addUserTheme({ name: 'A', bg: '#101820', accent: '#FEE715', backdrop: 'none' })!;
    const b = addUserTheme({ name: 'B', bg: '#000000', accent: '#FEE715', backdrop: 'none' })!; // b is active
    deleteUserTheme(a.id);
    expect(stored()).toMatchObject({ preset: b.id, custom: [b] });
    deleteUserTheme(b.id);
    expect(stored()).toMatchObject({ preset: 'blednify', accent: null, background: null, custom: [] });
  });

  test('what was written reads back the same (restart)', async () => {
    addUserTheme({ name: 'Dusk', bg: '#101820', accent: '#FEE715', backdrop: 'night' });
    const { parseThemePref } = await import('../src/core/theme-pref');
    expect(parseThemePref(disk.get(KEY))).toEqual(themeStore.getState());
  });
});
