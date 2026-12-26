const { withMainActivity } = require('expo/config-plugins');

// Android restores a killed app's task with its old launcher intent and hands the widget, tile or shortcut
// link to onNewIntent before React is loaded, where Expo drops it and the app opens on Home.
const override = `  override fun onNewIntent(intent: android.content.Intent) {
    setIntent(intent)
    intent.data?.let { expo.modules.linking.ExpoLinkingModule.initialURL = it }
    super.onNewIntent(intent)
  }`;

function addDeepLinkReplay(source) {
  if (source.includes('override fun onNewIntent(')) return source;
  const at = source.lastIndexOf('\n}');
  if (at < 0) throw new Error('with-deep-link-replay: MainActivity has no class body');
  return `${source.slice(0, at)}\n\n${override}${source.slice(at)}`;
}

module.exports = function withDeepLinkReplay(config) {
  return withMainActivity(config, (cfg) => {
    cfg.modResults.contents = addDeepLinkReplay(cfg.modResults.contents);
    return cfg;
  });
};
module.exports.addDeepLinkReplay = addDeepLinkReplay;
