import { LinearGradient } from 'expo-linear-gradient';
import { useState, type ReactElement } from 'react';
import { StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';

import { FX_PALETTES, GROUND_HEX, paletteEnds, paletteUniforms, tint, type FxPalette } from './palettes';
import { useFxReady } from './ready';
import { getFxRuntime } from './runtime';
import type { FxKind } from './effects';

export type FxProps = { palette?: FxPalette; seed?: number; speed?: number; intensity?: number; style?: StyleProp<ViewStyle> };
type Size = { width: number; height: number };

function useSize() {
  const [size, setSize] = useState<Size | null>(null);
  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize((prev) => (prev && Math.round(prev.width) === Math.round(width) && Math.round(prev.height) === Math.round(height) ? prev : { width, height }));
  };
  return { size, onLayout };
}

/** Cheap stand-in until Skia is ready (or if it failed): the near-black ground, tinted with the palette's ends. */
function Fallback({ palette, kind }: { palette: FxPalette; kind: FxKind }) {
  const { core, outer, mid } = paletteEnds(palette);
  const colors: [string, string, ...string[]] =
    kind === 'glow' ? [tint(mid, 0.32), tint(core, 0.12), tint(outer, 0.28)] : [tint(outer, 0.3), GROUND_HEX, GROUND_HEX, tint(mid, 0.3)];
  const locations: [number, number, ...number[]] = kind === 'glow' ? [0, 0.5, 1] : [0, 0.32, 0.68, 1];
  return <LinearGradient colors={colors} locations={locations} style={StyleSheet.absoluteFill} />;
}

type SurfaceProps = FxProps & { kind: FxKind; defaultPalette: FxPalette; extra?: Record<string, number | number[]> };

function FxSurface({ kind, defaultPalette, palette = defaultPalette, seed = 0, speed = 1, intensity = 1, style, extra }: SurfaceProps) {
  const ready = useFxReady();
  const { size, onLayout } = useSize();
  const runtime = ready ? getFxRuntime() : null;
  const base = { ...paletteUniforms(palette), uSeed: seed, uIntensity: intensity, ...extra };
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.clip, style]} onLayout={onLayout}>
      {runtime && size && size.width > 0 && size.height > 0 ? (
        runtime.renderFx({ kind, width: size.width, height: size.height, speed, base })
      ) : (
        <Fallback palette={palette} kind={kind} />
      )}
    </View>
  );
}

const VARIANTS = { edges: 0, top: 1, bottom: 2, diagonal: 3 } as const;

/** Iridescent "thermal camera" ribbons that sweep in from the edges and drift, leaving the middle dark for text. */
export function ThermalRibbons({ variant = 'edges', ...p }: FxProps & { variant?: 'edges' | 'top' | 'bottom' | 'diagonal' }): ReactElement {
  return <FxSurface {...p} kind="thermal" defaultPalette={FX_PALETTES.thermal} extra={{ uVariant: VARIANTS[variant] }} />;
}

/** Concentric wavy banded rings pulsing out from `origin` (0..1 of the view; default the centre). */
export function RippleRings({ origin, ...p }: FxProps & { origin?: { x: number; y: number } }): ReactElement {
  return <FxSurface {...p} kind="rings" defaultPalette={FX_PALETTES.violet} extra={{ uOrigin: [origin?.x ?? 0.5, origin?.y ?? 0.5] }} />;
}

/** Rainbow orbit rings sweeping past two corners, slowly turning. */
export function SwirlRings(p: FxProps): ReactElement {
  return <FxSurface {...p} kind="swirl" defaultPalette={FX_PALETTES.aurora} />;
}

/** Soft drifting colored glows (lava lamp); palette = the glow colors. */
export function GlowField(p: FxProps): ReactElement {
  return <FxSurface {...p} kind="glow" defaultPalette={FX_PALETTES.violet} />;
}

/** Animated film grain to lay over everything (transparent; nothing until Skia is ready). */
export function Grain({ opacity = 0.07, style }: { opacity?: number; style?: StyleProp<ViewStyle> }): ReactElement {
  const ready = useFxReady();
  const { size, onLayout } = useSize();
  const runtime = ready ? getFxRuntime() : null;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.clip, style]} onLayout={onLayout}>
      {runtime && size && size.width > 0 && size.height > 0 ? runtime.renderGrain({ width: size.width, height: size.height, opacity }) : null}
    </View>
  );
}

const styles = StyleSheet.create({ clip: { overflow: 'hidden' } });
