// The react-native stub shared by the test files, installed first by test/preload.ts (bunfig.toml).
// bun fixes a mocked module's export names when it is first imported and a later `mock.module` only updates their
// values, so the first stub has to carry everything any test needs from react-native (the engine test needs AppState);
// the stubs in individual test files then override Platform/StyleSheet values as before.
export const appStateListeners: ((state: string) => void)[] = [];

export const reactNativeStub = {
  Platform: { OS: 'android', Version: 34, select: (o: Record<string, unknown>) => o.android ?? o.default },
  StyleSheet: { create: <T>(s: T) => s, hairlineWidth: 1, absoluteFillObject: {} },
  PixelRatio: { get: () => 1 },
  AppState: {
    currentState: 'active',
    addEventListener: (_event: string, fn: (state: string) => void) => {
      appStateListeners.push(fn);
      return { remove: () => {} };
    },
  },
};
