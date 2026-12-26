import { expect, test } from 'bun:test';

const { addDeepLinkReplay } = require('../plugins/with-deep-link-replay');

const activity = `class MainActivity : ReactActivity() {
  override fun getMainComponentName(): String = "main"
}
`;

test('MainActivity keeps a link that arrives before React is loaded', () => {
  const patched = addDeepLinkReplay(activity);
  expect(patched).toContain('ExpoLinkingModule.initialURL = it');
  expect(patched.trimEnd().endsWith('super.onNewIntent(intent)\n  }\n}')).toBe(true);
  expect(addDeepLinkReplay(patched)).toBe(patched);
});
