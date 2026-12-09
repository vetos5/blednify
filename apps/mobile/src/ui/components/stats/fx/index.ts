/**
 * Procedural textures for Wrapped: Skia runtime shaders (SkSL), animated from Skia's clock. Native renders them right
 * away; web loads CanvasKit on first use and shows a dark palette-tinted gradient until then (or if it fails).
 */
import { FX_PALETTES, paletteUniforms, type FxPalette } from './palettes';
import { ensureFx } from './ready';
import { getFxRuntime } from './runtime';

export { FX_PALETTES, type FxPalette } from './palettes';
export { useFxReady } from './ready';
export { GlowField, Grain, RippleRings, SwirlRings, ThermalRibbons } from './components';

type TextureKind = 'thermal' | 'rings' | 'swirl' | 'glow';

const DEFAULT_PALETTE: Record<TextureKind, FxPalette> = {
  thermal: FX_PALETTES.thermal,
  rings: FX_PALETTES.violet,
  swirl: FX_PALETTES.aurora,
  glow: FX_PALETTES.violet,
};

/** Static PNG data URI of a texture rendered offscreen (for the shareable card, which view-shot must capture as a
 *  plain image). null when Skia isn't available. Thermal uses the 'edges' layout, rings pulse from the centre. */
export async function textureDataUri(
  kind: TextureKind,
  o: { width: number; height: number; seed?: number; palette?: FxPalette; time?: number },
): Promise<string | null> {
  if (!(await ensureFx())) return null;
  const runtime = getFxRuntime();
  if (!runtime || !(o.width > 0) || !(o.height > 0)) return null;
  const base = {
    ...paletteUniforms(o.palette ?? DEFAULT_PALETTE[kind]),
    uSeed: o.seed ?? 0,
    uIntensity: 1,
    ...(kind === 'thermal' ? { uVariant: 0 } : kind === 'rings' ? { uOrigin: [0.5, 0.5] } : {}),
  };
  try {
    return runtime.renderTextureUri(kind, o.width, o.height, base, o.time ?? 6);
  } catch (e) {
    console.warn('[fx] textureDataUri failed', e);
    return null;
  }
}
