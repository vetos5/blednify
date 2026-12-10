// Leaves Google's encrypted dependency-metadata block out of the APK signature. Only Google can read it, so
// F-Droid-style repos (IzzyOnDroid) flag it as an unknown binary blob.
const { withAppBuildGradle } = require('expo/config-plugins');

const BLOCK = `
android {
    dependenciesInfo {
        includeInApk = false
        includeInBundle = false
    }
}
`;

module.exports = (config) =>
  withAppBuildGradle(config, (c) => {
    if (!c.modResults.contents.includes('dependenciesInfo')) c.modResults.contents += BLOCK;
    return c;
  });
