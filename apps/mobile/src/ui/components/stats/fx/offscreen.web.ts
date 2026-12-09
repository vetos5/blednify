/**
 * Web: draws one frame of a shader offscreen with CanvasKit and encodes it as PNG (base64).
 *
 * GPU first, on a throwaway WebGL context that is torn down right after: Skia's own Surface.MakeOffscreen opens a
 * context per call and never releases it, and browsers cap live contexts (16 in Chrome), evicting the oldest, which
 * would be a visible canvas. If WebGL isn't available it falls back to CanvasKit's CPU raster at a reduced size (the
 * textures are soft, the <Image> showing it scales it back up): runtime effects run interpreted there, ~20 µs a pixel.
 */
import type { Uniforms } from '@shopify/react-native-skia';
import type { CanvasKit, RuntimeEffect, Surface } from 'canvaskit-wasm';

import { SKSL, type FxKind } from './shaders';

const CPU_MAX_PIXELS = 160 * 284;

const effects = new Map<FxKind, RuntimeEffect | null>();

function effectFor(CK: CanvasKit, kind: FxKind): RuntimeEffect | null {
  if (!effects.has(kind)) {
    const effect = CK.RuntimeEffect.Make(SKSL[kind], (err) => console.warn(`[fx] ${kind} shader failed to compile`, err));
    effects.set(kind, effect);
  }
  return effects.get(kind) ?? null;
}

/** Uniform values in the effect's declaration order, flattened (what makeShader wants). */
function flatten(effect: RuntimeEffect, uniforms: Uniforms): number[] {
  const out: number[] = [];
  const push = (v: unknown) => {
    if (typeof v === 'number') out.push(v);
    else if (Array.isArray(v) || v instanceof Float32Array) v.forEach(push);
  };
  for (let i = 0; i < effect.getUniformCount(); i++) {
    const name = effect.getUniformName(i);
    if (!(name in uniforms)) throw new Error(`[fx] uniform ${name} missing`);
    push(uniforms[name]);
  }
  return out;
}

function drawAndEncode(CK: CanvasKit, surface: Surface, effect: RuntimeEffect, uniforms: Uniforms): Uint8Array | null {
  const shader = effect.makeShader(flatten(effect, uniforms));
  const paint = new CK.Paint();
  try {
    paint.setShader(shader);
    surface.getCanvas().drawPaint(paint);
    surface.flush();
    const image = surface.makeImageSnapshot();
    try {
      return image.encodeToBytes();
    } finally {
      image.delete();
    }
  } finally {
    paint.delete();
    shader.delete();
  }
}

function renderGpu(CK: CanvasKit, effect: RuntimeEffect, uniforms: Uniforms, w: number, h: number): Uint8Array | null {
  if (typeof OffscreenCanvas === 'undefined') return null;
  const canvas = new OffscreenCanvas(w, h);
  const handle = CK.GetWebGLContext(canvas);
  if (!handle) return null;
  const gr = CK.MakeWebGLContext(handle);
  let surface: Surface | null = null;
  try {
    surface = gr ? CK.MakeRenderTarget(gr, w, h) : null;
    return surface ? drawAndEncode(CK, surface, effect, uniforms) : null;
  } finally {
    surface?.delete();
    if (gr) {
      gr.releaseResourcesAndAbandonContext();
      gr.delete();
    }
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    CK.deleteContext(handle);
    // Clears CanvasKit's current-context globals, which would otherwise keep the canvas alive (a no-op on a deleted
    // handle; what Skia's own static renderer does too).
    CK.MakeWebGLContext(handle);
  }
}

function renderCpu(CK: CanvasKit, effect: RuntimeEffect, uniforms: Uniforms, w: number, h: number): Uint8Array | null {
  const s = Math.min(1, Math.sqrt(CPU_MAX_PIXELS / (w * h)));
  const cw = Math.max(1, Math.round(w * s));
  const ch = Math.max(1, Math.round(h * s));
  const surface = CK.MakeSurface(cw, ch);
  if (!surface) return null;
  try {
    return drawAndEncode(CK, surface, effect, { ...uniforms, uRes: [cw, ch] });
  } finally {
    surface.delete();
  }
}

function base64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function shaderPngBase64(kind: FxKind, uniforms: Uniforms, width: number, height: number): string | null {
  const CK = (globalThis as { CanvasKit?: CanvasKit }).CanvasKit;
  const effect = CK ? effectFor(CK, kind) : null;
  if (!CK || !effect) return null;
  let bytes: Uint8Array | null = null;
  try {
    bytes = renderGpu(CK, effect, uniforms, width, height);
  } catch (e) {
    console.warn('[fx] WebGL texture render failed, using the CPU', e);
  }
  bytes ??= renderCpu(CK, effect, uniforms, width, height);
  return bytes && bytes.length > 0 ? base64(bytes) : null;
}
