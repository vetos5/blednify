// Web build: expo-sqlite's web worker loads wa-sqlite from a .wasm asset.
const { resolve } = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.resolver.assetExts.push('wasm');
// Local imports share the dependency-free Dolby bitstream parser with the server.
config.watchFolders.push(resolve(__dirname, '../server/src'));

// Inline requires (React Native's own default, which Expo turns off): a module is evaluated where its import is first
// used instead of at the top of the importing file, so what the first screen does not touch is not evaluated before
// the first frame (and the `@/core` barrel no longer pulls in every module behind it). Side-effect imports
// (`import './x'`) and what a module does at its own top level are unchanged. Set BLEDNIFY_INLINE_REQUIRES=0 when
// bundling to get the old eager order back (see docs/PERFORMANCE.md, "Round 8").
if (process.env.BLEDNIFY_INLINE_REQUIRES !== '0') {
  const getTransformOptions = config.transformer.getTransformOptions;
  config.transformer.getTransformOptions = async (...args) => {
    const options = await getTransformOptions(...args);
    return { ...options, transform: { ...options.transform, inlineRequires: true } };
  };
}

module.exports = config;
