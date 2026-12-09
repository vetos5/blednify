/**
 * Native: draws one frame of a shader into a GPU offscreen surface and encodes it as PNG (base64). offscreen.web.ts is
 * the web twin.
 */
import { Skia, processUniforms, type Uniforms } from '@shopify/react-native-skia';

import { effectFor, type FxKind } from './effects';

export function shaderPngBase64(kind: FxKind, uniforms: Uniforms, width: number, height: number): string | null {
  const effect = effectFor(kind);
  if (!effect) return null;
  const surface = Skia.Surface.MakeOffscreen(width, height) ?? Skia.Surface.Make(width, height);
  if (!surface) return null;
  const paint = Skia.Paint();
  const shader = effect.makeShader(processUniforms(effect, uniforms));
  try {
    paint.setShader(shader);
    surface.getCanvas().drawPaint(paint);
    surface.flush();
    const image = surface.makeImageSnapshot();
    try {
      return image.encodeToBase64() || null;
    } finally {
      image.dispose();
    }
  } finally {
    shader.dispose();
    paint.dispose();
    surface.dispose();
  }
}
