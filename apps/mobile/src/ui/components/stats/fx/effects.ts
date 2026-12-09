/**
 * Compiled runtime effects, built on first use (on web this module is only evaluated after CanvasKit has loaded).
 */
import { Skia, type SkRuntimeEffect } from '@shopify/react-native-skia';

import { SKSL, type EffectName } from './shaders';

export type { EffectName, FxKind } from './shaders';

const compiled = new Map<EffectName, SkRuntimeEffect | null>();

/** The effect for `name`, compiled once; null (with a warning) if it doesn't compile. */
export function effectFor(name: EffectName): SkRuntimeEffect | null {
  if (!compiled.has(name)) {
    let effect: SkRuntimeEffect | null = null;
    let error: unknown = null;
    try {
      effect = Skia.RuntimeEffect.Make(SKSL[name]);
    } catch (e) {
      error = e;
    }
    if (!effect) console.warn(`[fx] ${name} shader failed to compile`, error ?? '');
    compiled.set(name, effect);
  }
  return compiled.get(name) ?? null;
}
