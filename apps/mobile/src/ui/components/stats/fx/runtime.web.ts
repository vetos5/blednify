/**
 * Web: CanvasKit (Skia's wasm build, ~8 MB) loads once, on the first texture someone asks for. The wasm ships as a
 * hashed Metro asset (metro.config.js lists 'wasm' in assetExts) and is located through expo-asset. Only after it has
 * loaded is ./skia evaluated: @shopify/react-native-skia builds its web API from global.CanvasKit when its module runs.
 * Both the CanvasKit JS glue and ./skia are dynamic imports, so neither lands in the startup bundle.
 */
import { Asset } from 'expo-asset';

import type { FxRuntime } from './runtime';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const CANVASKIT_WASM: Parameters<typeof Asset.fromModule>[0] = require('canvaskit-wasm/bin/full/canvaskit.wasm');

let runtime: FxRuntime | null = null;
let loading: Promise<FxRuntime | null> | null = null;

export function getFxRuntime(): FxRuntime | null {
  return runtime;
}

export function loadFxRuntime(): Promise<FxRuntime | null> {
  loading ??= (async () => {
    try {
      const wasm = Asset.fromModule(CANVASKIT_WASM).uri;
      const { LoadSkiaWeb } = await import('@shopify/react-native-skia/lib/module/web/LoadSkiaWeb');
      await LoadSkiaWeb({ locateFile: (file) => (file.endsWith('.wasm') ? wasm : file) });
      runtime = await import('./skia');
      return runtime;
    } catch (e) {
      console.warn('[fx] Skia (CanvasKit) failed to load; textures fall back to gradients', e);
      return null;
    }
  })();
  return loading;
}
