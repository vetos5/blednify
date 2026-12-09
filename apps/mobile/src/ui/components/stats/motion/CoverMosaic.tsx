import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';

import { Artwork } from '@/ui/components/Artwork';

import { hashString, inOutCubic, lerp, outCubic, seededRandom, seg, useTimeline } from './shared';

export type MosaicCover = { uri: string | null; label: string };

export type CoverMosaicProps = {
  covers: readonly MosaicCover[];
  /** Index into `covers` of the cover that becomes the hero; default 0. */
  focus?: number;
  size: { width: number; height: number };
  delay?: number;
  onFocused?: () => void;
  style?: StyleProp<ViewStyle>;
};

const COLS = 6;
const MIN_ROWS = 4;
const MAX_ROWS = 10;
/** Tile edge as a share of its grid cell: small covers with dark gaps between them. */
const TILE_FILL = 0.6;
const HERO_SHARE = 0.72;

// Timeline (ms). Tiles fade in at random over the first ~1.1 s, then the focus phase: the others dim, shrink and drift
// out while the hero flies to the centre; whatever is left of the grid fades away as it lands.
const APPEAR_SPREAD = 650;
const APPEAR_MS = 420;
const FOCUS_AT = 1150;
const DIM_MS = 650;
const DIM_TO = 0.15;
const DRIFT_MS = 1450;
const SHRINK_TO = 0.55;
const FLY_AT = 1200;
const FLY_MS = 1300;
const FADE_AT = 2150;
const FADE_MS = 450;
const COVER_MOSAIC_MS = 2600;

type Tile = {
  key: string;
  cover: MosaicCover;
  placeholder: boolean;
  left: number;
  top: number;
  /** Resting scale and opacity: the closer to the focus, the bigger and brighter (a soft lens on the grid). */
  scale: number;
  opacity: number;
  delay: number;
  /** Outward drift during the focus phase. */
  dx: number;
  dy: number;
};

type Layout = {
  tiles: Tile[];
  tile: number;
  hero: { cover: MosaicCover; placeholder: boolean; size: number; left: number; top: number; scale0: number; dx0: number; dy0: number };
};

function buildLayout(covers: readonly MosaicCover[], focus: number, width: number, height: number): Layout {
  const cellW = width / COLS;
  const rows = Math.min(MAX_ROWS, Math.max(MIN_ROWS, Math.round(height / cellW)));
  const cellH = height / rows;
  const tile = Math.max(8, Math.round(Math.min(cellW, cellH) * TILE_FILL));
  const fc = Math.min(COLS - 1, Math.floor(COLS * 0.36));
  const fr = Math.min(rows - 1, Math.floor(rows * 0.58));
  const fx = (fc + 0.5) * cellW;
  const fy = (fr + 0.5) * cellH;
  const cx = width / 2;
  const cy = height / 2;
  const heroSize = Math.round(Math.min(width, height) * HERO_SHARE);

  const focusIndex = covers.length ? Math.min(covers.length - 1, Math.max(0, Math.round(focus))) : -1;
  const pool = covers.filter((_, i) => i !== focusIndex);
  const rand = seededRandom(hashString(`${covers.map((c) => c.label).join('|')}#${rows}`));
  // Shuffle the pool once per pass so repeats don't line up in rows.
  let order: MosaicCover[] = [];
  const next = (k: number): { cover: MosaicCover; placeholder: boolean } => {
    if (!pool.length) return { cover: { uri: null, label: `tile ${k}` }, placeholder: true };
    if (!order.length) {
      order = [...pool];
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
    }
    return { cover: order.pop()!, placeholder: false };
  };

  let maxD = 0;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < COLS; c++) maxD = Math.max(maxD, Math.hypot((c + 0.5) * cellW - fx, (r + 0.5) * cellH - fy));

  const tiles: Tile[] = [];
  let k = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < COLS; c++) {
      if (r === fr && c === fc) continue;
      const x = (c + 0.5) * cellW;
      const y = (r + 0.5) * cellH;
      const d = maxD > 0 ? Math.hypot(x - fx, y - fy) / maxD : 0;
      const ox = x - cx;
      const oy = y - cy;
      const len = Math.hypot(ox, oy) || 1;
      const push = len * 0.22 + heroSize * 0.14;
      const { cover, placeholder } = next(k++);
      tiles.push({
        key: `${r}-${c}`,
        cover,
        placeholder,
        left: x - tile / 2,
        top: y - tile / 2,
        scale: lerp(1.2, 0.62, Math.pow(d, 0.7)),
        opacity: lerp(1, 0.3, Math.pow(d, 0.8)),
        delay: APPEAR_SPREAD * (0.5 * rand() + 0.5 * d),
        dx: (ox / len) * push,
        dy: (oy / len) * push,
      });
    }
  }

  const heroCover = focusIndex >= 0 ? covers[focusIndex] : { uri: null, label: 'tile hero' };
  return {
    tiles,
    tile,
    hero: {
      cover: heroCover,
      placeholder: focusIndex < 0,
      size: heroSize,
      left: (width - heroSize) / 2,
      top: (height - heroSize) / 2,
      scale0: (tile * 1.3) / heroSize,
      dx0: fx - cx,
      dy0: fy - cy,
    },
  };
}

/**
 * A grid of album covers that fades in at random; then every tile but the focus dims, shrinks and drifts away while the
 * focus cover flies from its tile to the centre and grows to min(width, height) × 0.72. Ends with that hero alone and
 * calls onFocused (after ~2.6 s). The hero is one overlay animated with transforms from the tile's rect, so nothing
 * relayouts; tiles are small Artworks (cached thumbnails) and are unmounted once the hero has landed.
 */
export function CoverMosaic({ covers, focus = 0, size, delay = 0, onFocused, style }: CoverMosaicProps): ReactElement {
  const { width, height } = size;
  const layout = useMemo(() => (width > 0 && height > 0 ? buildLayout(covers, focus, width, height) : null), [covers, focus, width, height]);
  const t = useTimeline(COVER_MOSAIC_MS, delay);
  // Which run (delay) has landed: a new delay restarts the timeline, so the grid has to come back with it.
  const [landedFor, setLandedFor] = useState<number | null>(null);
  const landed = landedFor === delay;
  const onFocusedRef = useRef(onFocused);
  useEffect(() => {
    onFocusedRef.current = onFocused;
  });
  useEffect(() => {
    const timer = setTimeout(() => {
      setLandedFor(delay);
      onFocusedRef.current?.();
    }, Math.max(0, delay) + COVER_MOSAIC_MS);
    return () => clearTimeout(timer);
  }, [delay]);

  return (
    <View style={[{ width, height }, style]} pointerEvents="none">
      {layout && !landed
        ? layout.tiles.map((tile) => <MosaicTile key={tile.key} t={t} tile={tile} size={layout.tile} />)
        : null}
      {layout ? <Hero t={t} hero={layout.hero} /> : null}
    </View>
  );
}

function MosaicTile({ t, tile, size }: { t: SharedValue<number>; tile: Tile; size: number }) {
  const { delay, opacity, scale, dx, dy } = tile;
  const anim = useAnimatedStyle(() => {
    const tv = t.value;
    const a = outCubic(seg(tv, delay, APPEAR_MS));
    const dim = inOutCubic(seg(tv, FOCUS_AT, DIM_MS));
    const g = inOutCubic(seg(tv, FOCUS_AT, DRIFT_MS));
    const gone = seg(tv, FADE_AT, FADE_MS);
    return {
      opacity: opacity * a * lerp(1, DIM_TO, dim) * (1 - gone),
      transform: [{ translateX: dx * g }, { translateY: dy * g }, { scale: scale * lerp(0.7, 1, a) * lerp(1, SHRINK_TO, g) }],
    };
  });
  return (
    <Animated.View style={[styles.abs, { left: tile.left, top: tile.top, width: size, height: size }, anim]}>
      <Artwork
        uri={tile.cover.uri}
        label={tile.cover.label}
        size={size}
        radius={2}
        priority="low"
        fallbackIcon={tile.placeholder ? 'musical-note' : undefined}
      />
    </Animated.View>
  );
}

function Hero({ t, hero }: { t: SharedValue<number>; hero: Layout['hero'] }) {
  const { scale0, dx0, dy0 } = hero;
  const anim = useAnimatedStyle(() => {
    const tv = t.value;
    const a = outCubic(seg(tv, 0, APPEAR_MS));
    const f = inOutCubic(seg(tv, FLY_AT, FLY_MS));
    return {
      opacity: a,
      transform: [{ translateX: dx0 * (1 - f) }, { translateY: dy0 * (1 - f) }, { scale: lerp(scale0 * lerp(0.7, 1, a), 1, f) }],
    };
  });
  return (
    <Animated.View style={[styles.abs, { left: hero.left, top: hero.top, width: hero.size, height: hero.size }, anim]}>
      <Artwork
        uri={hero.cover.uri}
        label={hero.cover.label}
        size={hero.size}
        radius={Math.round(hero.size * 0.03)}
        priority="high"
        fallbackIcon={hero.placeholder ? 'musical-note' : undefined}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  abs: { position: 'absolute' },
});
