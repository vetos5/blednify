/**
 * Native: Skia is linked into the app, so the textures are available synchronously. runtime.web.ts is the web twin
 * (loads CanvasKit first); native never bundles it.
 */
import * as skia from './skia';

export type FxRuntime = typeof skia;

export function getFxRuntime(): FxRuntime | null {
  return skia;
}

export function loadFxRuntime(): Promise<FxRuntime | null> {
  return Promise.resolve(skia);
}
