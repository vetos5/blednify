/**
 * The Skia half of the textures. Imports @shopify/react-native-skia, so on web it may only be evaluated after
 * CanvasKit has loaded (runtime.web.ts imports it dynamically); on native runtime.ts imports it directly.
 */
import { Canvas, Fill, Shader, useClock, type Uniforms } from '@shopify/react-native-skia';
import { PixelRatio, View } from 'react-native';
import { useDerivedValue } from 'react-native-reanimated';

import { effectFor, type FxKind } from './effects';
import { shaderPngBase64 } from './offscreen';

export type { FxKind } from './effects';

/** Seconds of the sweep-in after mount. */
const INTRO_S = 2.2;

/** Texture resolution per kind, in dp per texel: the fields are soft, so they render small and scale up. */
const TEXEL_DP: Record<FxKind, number> = { thermal: 1.25, rings: 1, swirl: 1, glow: 2 };

/** Canvas box that renders `k`-dp texels and is scaled up to cover width x height. The transform sits on a wrapping
 *  View (`frame`): Skia's web <Canvas> ignores a transform in its own style. */
function scaledBox(width: number, height: number, k: number) {
  const w = Math.ceil(width / k);
  const h = Math.ceil(height / k);
  return {
    w,
    h,
    frame: {
      position: 'absolute' as const,
      left: 0,
      top: 0,
      width: w,
      height: h,
      transform: [{ translateX: (w * k - w) / 2 }, { translateY: (h * k - h) / 2 }, { scale: k }],
    },
    canvas: { width: w, height: h },
  };
}

export type FxCanvasProps = {
  kind: FxKind;
  width: number;
  height: number;
  speed: number;
  /** Static uniforms (palette, seed, intensity, variant/origin); uRes, uTime and uIntro are added here. */
  base: Uniforms;
};

function FxCanvas({ kind, width, height, speed, base }: FxCanvasProps) {
  const effect = effectFor(kind);
  const clock = useClock();
  const k = Math.max(1, TEXEL_DP[kind] * PixelRatio.get());
  const box = scaledBox(width, height, k);
  const res = [box.w, box.h];
  const uniforms = useDerivedValue(() => {
    const s = clock.value / 1000;
    return { ...base, uRes: res, uTime: s * speed, uIntro: Math.min(1, s / INTRO_S) };
  });
  if (!effect) return null;
  return (
    <View style={box.frame}>
      <Canvas style={box.canvas}>
        <Fill>
          <Shader source={effect} uniforms={uniforms} />
        </Fill>
      </Canvas>
    </View>
  );
}

function GrainCanvas({ width, height, opacity }: { width: number; height: number; opacity: number }) {
  const clock = useClock();
  // Specks ~1.5 device pixels wide, softened by the upscale.
  const k = 1.5;
  const box = scaledBox(width, height, k);
  const px = PixelRatio.get();
  const uniforms = useDerivedValue(() => ({ uTime: clock.value / 1000, uOpacity: opacity, uPx: px }));
  const grain = effectFor('grain');
  if (!grain) return null;
  return (
    <View style={box.frame}>
      <Canvas style={box.canvas}>
        <Fill>
          <Shader source={grain} uniforms={uniforms} />
        </Fill>
      </Canvas>
    </View>
  );
}

export function renderFx(p: FxCanvasProps) {
  return <FxCanvas {...p} />;
}

export function renderGrain(p: { width: number; height: number; opacity: number }) {
  return <GrainCanvas {...p} />;
}

/** Draws one frame of a texture offscreen and returns it as a PNG data URI (null on failure). */
export function renderTextureUri(kind: FxKind, width: number, height: number, base: Uniforms, time: number): string | null {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const b64 = shaderPngBase64(kind, { ...base, uRes: [w, h], uTime: time, uIntro: 1 }, w, h);
  return b64 ? `data:image/png;base64,${b64}` : null;
}
