// Android TV / Google TV: the same APK appears in the TV launcher with a banner, and nothing about it changes on a
// phone. The leanback entry sits on MainActivity itself with only LEANBACK_LAUNCHER, so phone launchers (which list
// CATEGORY_LAUNCHER, the app-icon aliases) never show a second icon. Nothing is required of the hardware.
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const LEANBACK = 'android.intent.category.LEANBACK_LAUNCHER';
/** Features a TV may lack; the permissions and defaults would otherwise ask the store for them. */
const OPTIONAL = ['android.software.leanback', 'android.hardware.touchscreen', 'android.hardware.wifi'];

function withTvManifest(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    const features = (manifest['uses-feature'] ?? []).filter((f) => !OPTIONAL.includes(f.$['android:name']));
    for (const name of OPTIONAL) features.push({ $: { 'android:name': name, 'android:required': 'false' } });
    manifest['uses-feature'] = features;

    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    app.$['android:banner'] = '@drawable/tv_banner';
    const main = AndroidConfig.Manifest.getMainActivityOrThrow(cfg.modResults);
    const filters = (main['intent-filter'] ?? []).filter((f) => !(f.category ?? []).some((c) => c.$['android:name'] === LEANBACK));
    filters.push({
      action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }],
      category: [{ $: { 'android:name': LEANBACK } }],
    });
    main['intent-filter'] = filters;
    return cfg;
  });
}

function withTvBanner(config) {
  return withDangerousMod(config, [
    'android',
    (cfg) => {
      const dir = path.join(cfg.modRequest.platformProjectRoot, 'app/src/main/res/drawable-xhdpi');
      fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(path.join(cfg.modRequest.projectRoot, 'assets/brand/tv-banner.png'), path.join(dir, 'tv_banner.png'));
      return cfg;
    },
  ]);
}

module.exports = function withAndroidTv(config) {
  return withTvBanner(withTvManifest(config));
};
