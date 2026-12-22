import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useIsFocused } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, useWindowDimensions, View, type ImageStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';

import { useColors, type Palette } from '../theme';

/** Deterministic PRNG so every screen draws the same sky (no jump when navigating). */
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

type Star = { x: number; y: number; r: number; o: number };

/** Static stars on a 100 x 200 grid (stretched to cover the screen). */
const STARS: Star[] = (() => {
  const rand = rng(7);
  return Array.from({ length: 110 }, () => {
    const big = rand() > 0.9;
    return { x: rand() * 100, y: rand() * 200, r: big ? 0.32 + rand() * 0.18 : 0.12 + rand() * 0.16, o: 0.25 + rand() * 0.55 };
  });
})();

type Spot = { left: `${number}%`; top: `${number}%`; size: number; delay: number; duration: number };

/**
 * Every twinkle and meteor runs on one shared cycle: a burst of motion, then a still gap. Any change in the
 * backdrop redraws the whole window (glass blur included), so constant twinkling kept the GPU busy and the
 * battery draining even with the app idle. Within a cycle, motion happens in the first ~4 s only.
 */
const CYCLE_MS = 10_000;

function spots(seed: number, count: number, minSize: number, sizeRange: number): Spot[] {
  const rand = rng(seed);
  return Array.from({ length: count }, () => ({
    left: `${4 + rand() * 92}%`,
    top: `${3 + rand() * 85}%`,
    size: minSize + Math.round(rand() * sizeRange),
    // Start offset inside the burst, and the rise time (the fall takes as long).
    delay: Math.round(rand() * 1600),
    duration: 700 + Math.round(rand() * 500),
  }));
}

/** Brighter stars that twinkle (Starry night). */
const TWINKLERS = spots(42, 9, 2, 2);
/** Haloed stars and four-point sparkles (Night sky). */
const GLOWS = spots(11, 10, 3, 2);
const SPARKLES = spots(23, 8, 9, 6);

/** Brightness between twinkles. */
const TWINKLE_REST = 0.35;

/**
 * One twinkle per cycle (rest → 1 → rest, `delay` into the cycle), then still until the next cycle.
 * Static at `idle` when not animating: fully on for reduced motion, the resting brightness for a still copy of a
 * live sky (the status-bar band), so a copied star doesn't sit brighter and bigger than the same star beside it.
 */
function useTwinkle(animate: boolean, idle: number, delay: number, duration: number) {
  const o = useSharedValue(animate ? TWINKLE_REST : idle);
  useEffect(() => {
    if (!animate) {
      o.set(idle);
      return;
    }
    const ease = Easing.inOut(Easing.quad);
    o.set(TWINKLE_REST);
    o.set(
      withDelay(
        delay,
        withRepeat(
          withSequence(
            withTiming(1, { duration, easing: ease }),
            withTiming(TWINKLE_REST, { duration, easing: ease }),
            // Hold still for the rest of the cycle (no frames are drawn while nothing changes).
            withDelay(CYCLE_MS - 2 * duration, withTiming(TWINKLE_REST, { duration: 0 })),
          ),
          -1,
        ),
      ),
    );
    return () => cancelAnimation(o);
  }, [o, animate, idle, delay, duration]);
  return o;
}

type Motion = { animate: boolean; idle: number };

function Twinkle({ spot, color, motion }: { spot: Spot; color: string; motion: Motion }) {
  const o = useTwinkle(motion.animate, motion.idle, spot.delay, spot.duration);
  const style = useAnimatedStyle(() => ({ opacity: o.get(), transform: [{ scale: 0.7 + o.get() * 0.5 }] }));
  const { left, top, size } = spot;
  return (
    <Animated.View
      style={[
        { position: 'absolute', left, top, width: size, height: size, borderRadius: size / 2, backgroundColor: color },
        { shadowColor: color, shadowOpacity: 0.9, shadowRadius: 4, shadowOffset: { width: 0, height: 0 } },
        style,
      ]}
    />
  );
}

/** A star with a soft halo (two translucent rings around a bright core). */
function GlowStar({ spot, color, motion }: { spot: Spot; color: string; motion: Motion }) {
  const o = useTwinkle(motion.animate, motion.idle, spot.delay, spot.duration + 300);
  const style = useAnimatedStyle(() => ({ opacity: 0.45 + o.get() * 0.55 }));
  const halo = spot.size * 5;
  return (
    <Animated.View
      style={[{ position: 'absolute', left: spot.left, top: spot.top, width: halo, height: halo, marginLeft: -halo / 2, marginTop: -halo / 2 }, style]}
    >
      <View style={[styles.center, { width: halo, height: halo, borderRadius: halo / 2, backgroundColor: color, opacity: 0.08 }]} />
      <View
        style={[
          styles.abs,
          { left: halo * 0.3, top: halo * 0.3, width: halo * 0.4, height: halo * 0.4, borderRadius: halo * 0.2, backgroundColor: color, opacity: 0.18 },
        ]}
      />
      <View
        style={[
          styles.abs,
          {
            left: (halo - spot.size) / 2,
            top: (halo - spot.size) / 2,
            width: spot.size,
            height: spot.size,
            borderRadius: spot.size / 2,
            backgroundColor: '#FFFFFF',
          },
        ]}
      />
    </Animated.View>
  );
}

/** A four-point sparkle (✦ drawn as two thin crossed bars) that pulses and turns slightly. */
function Sparkle({ spot, color, motion }: { spot: Spot; color: string; motion: Motion }) {
  const o = useTwinkle(motion.animate, motion.idle, spot.delay, spot.duration);
  const style = useAnimatedStyle(() => ({
    opacity: 0.3 + o.get() * 0.7,
    transform: [{ scale: 0.6 + o.get() * 0.5 }, { rotate: `${o.get() * 20}deg` }],
  }));
  const s = spot.size;
  const bar = Math.max(1.5, s / 7);
  return (
    <Animated.View style={[{ position: 'absolute', left: spot.left, top: spot.top, width: s, height: s }, style]}>
      <View style={[styles.abs, { left: (s - bar) / 2, top: 0, width: bar, height: s, borderRadius: bar, backgroundColor: color }]} />
      <View style={[styles.abs, { top: (s - bar) / 2, left: 0, height: bar, width: s, borderRadius: bar, backgroundColor: color }]} />
    </Animated.View>
  );
}

type Meteor = { startX: number; startY: number; delay: number; every: number; length: number };

/**
 * Shooting stars: start (fraction of the screen), first delay and repeat period in ms, trail length. Periods
 * are whole cycles and delays land inside a cycle's burst, so meteors never break up the still gaps.
 */
const METEORS: readonly Meteor[] = [
  { startX: 0.85, startY: 0.04, delay: 1200, every: 2 * CYCLE_MS, length: 120 },
  { startX: 0.55, startY: 0.18, delay: CYCLE_MS + 900, every: 3 * CYCLE_MS, length: 90 },
  { startX: 1.05, startY: 0.35, delay: 2 * CYCLE_MS + 1500, every: 4 * CYCLE_MS, length: 140 },
];
/** Travel direction: down and to the left. */
const METEOR_ANGLE = 152;
const METEOR_FLIGHT_MS = 1100;

function ShootingStar({ meteor, color }: { meteor: Meteor; color: string }) {
  const { width, height } = useWindowDimensions();
  const t = useSharedValue(0);
  useEffect(() => {
    t.set(0);
    t.set(
      withDelay(
        meteor.delay,
        withRepeat(
          withSequence(
            withTiming(1, { duration: METEOR_FLIGHT_MS, easing: Easing.in(Easing.quad) }),
            withDelay(meteor.every - METEOR_FLIGHT_MS, withTiming(0, { duration: 0 })),
          ),
          -1,
        ),
      ),
    );
    return () => cancelAnimation(t);
  }, [t, meteor]);
  const travel = Math.max(width, height) * 0.55;
  const rad = (METEOR_ANGLE * Math.PI) / 180;
  const dx = Math.cos(rad) * travel;
  const dy = Math.sin(rad) * travel;
  const style = useAnimatedStyle(() => ({
    // Fade in quickly, out over the last third of the flight; hidden between flights.
    opacity: t.get() === 0 ? 0 : Math.min(1, t.get() * 6) * Math.min(1, (1 - t.get()) * 3),
    transform: [{ translateX: t.get() * dx }, { translateY: t.get() * dy }, { rotate: `${METEOR_ANGLE}deg` }],
  }));
  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          left: meteor.startX * width - meteor.length,
          top: meteor.startY * height,
          width: meteor.length,
          height: 2,
          transformOrigin: 'right',
        },
        style,
      ]}
    >
      <LinearGradient
        colors={['transparent', color]}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={[StyleSheet.absoluteFill, { borderRadius: 1 }]}
      />
      <View style={[styles.meteorHead, { backgroundColor: '#FFFFFF', shadowColor: color }]} />
    </Animated.View>
  );
}

function StarDots({ tint }: { tint: string }) {
  return (
    <Svg style={StyleSheet.absoluteFill} viewBox="0 0 100 200" preserveAspectRatio="xMidYMid slice">
      {STARS.map((s, i) => (
        <Circle key={i} cx={s.x} cy={s.y} r={s.r} fill={tint} opacity={s.o} />
      ))}
    </Svg>
  );
}

function Stars({ colors, motion }: { colors: Palette; motion: Motion }) {
  const tint = colors.isLight ? colors.textTertiary : '#FFFFFF';
  return (
    <>
      <LinearGradient
        colors={[colors.accentSoft, 'transparent', 'transparent', colors.accentSoft]}
        locations={[0, 0.35, 0.7, 1]}
        style={StyleSheet.absoluteFill}
      />
      <StarDots tint={tint} />
      {TWINKLERS.map((t, i) => (
        <Twinkle key={i} spot={t} color={i % 3 === 0 ? colors.accent : tint} motion={motion} />
      ))}
    </>
  );
}

/** Night sky: violet-to-indigo depth, haloed stars, four-point sparkles and the odd shooting star. */
function NightSky({ colors, motion }: { colors: Palette; motion: Motion }) {
  const starTint = '#D8E2FF';
  return (
    <>
      <LinearGradient
        colors={['#2A0A5E', 'transparent', colors.surface]}
        locations={[0, 0.55, 1]}
        style={[StyleSheet.absoluteFill, { opacity: 0.55 }]}
      />
      <StarDots tint={starTint} />
      {GLOWS.map((g, i) => (
        <GlowStar key={`g${i}`} spot={g} color={i % 2 ? colors.accent : starTint} motion={motion} />
      ))}
      {SPARKLES.map((s, i) => (
        <Sparkle key={`s${i}`} spot={s} color={starTint} motion={motion} />
      ))}
      {motion.animate ? METEORS.map((m, i) => <ShootingStar key={`m${i}`} meteor={m} color={colors.accent} />) : null}
    </>
  );
}

/*
 * Bled's night: a few skyscrapers under air defence, drawn as one still picture. The tracer bursts, the flash of an
 * interception and its falling wreckage are pre-rendered layers (see tools in blednify-launch/reels/banner3d/sky_still.py);
 * the only thing that ever changes is the opacity of four of them, on the UI thread, so they blink on and fade.
 */

/**
 * The skyline: one long panorama of towers, cut into square tiles. A phone only reaches the first; wider
 * screens see further along it.
 */
const CITY = [
  require('../../../assets/sky/skyline-0.png'),
  require('../../../assets/sky/skyline-1.png'),
  require('../../../assets/sky/skyline-2.png'),
  require('../../../assets/sky/skyline-3.png'),
  require('../../../assets/sky/skyline-4.png'),
  require('../../../assets/sky/skyline-5.png'),
];
const SKY = {
  burstA: require('../../../assets/sky/burst-a.png'),
  burstB: require('../../../assets/sky/burst-b.png'),
  burstC: require('../../../assets/sky/burst-c.png'),
  hit: require('../../../assets/sky/hit.png'),
};

/** Bled's own cycle: four blinks (each a few seconds long) and a dark gap, then again. */
const BLED_CYCLE_MS = 12_000;

/** Opacity keyframes, each `[duration ms, value]` from 0 (a tracer burst: two pulses of the guns, then it burns out). */
const BURST_KEYS: readonly Key[] = [
  [90, 1],
  [140, 0.45],
  [90, 1],
  [300, 0.8],
  [1500, 0],
];
/** An interception: a flash, a flicker of the wreckage burning, then the glow dims away. */
const HIT_KEYS: readonly Key[] = [
  [70, 1],
  [260, 0.55],
  [120, 0.95],
  [600, 0.45],
  [1900, 0],
];
type Key = readonly [number, number];

type Blink = { art: keyof typeof SKY; delay: number; keys: readonly Key[]; still: number };
/** Moments in the cycle when each layer lights up; `still` is how bright it sits when nothing moves. */
const TRACERS: readonly (Blink & { gun: number; art: 'burstA' | 'burstB' | 'burstC' })[] = [
  { art: 'burstA', gun: 0.18, delay: 400, keys: BURST_KEYS, still: 0.75 },
  { art: 'burstB', gun: 0.84, delay: 3400, keys: BURST_KEYS, still: 0.4 },
  { art: 'burstC', gun: 0.52, delay: 8200, keys: BURST_KEYS, still: 0 },
];
const HIT: Blink = { art: 'hit', delay: 4600, keys: HIT_KEYS, still: 0.6 };
/** Where the interception happens, as a fraction of the screen, and where that point sits inside hit.png. */
const HIT_AT = { x: 0.6, y: 0.3 };
const HIT_ANCHOR = { x: 384 / 768, y: 280 / 768 };

/** Where everything stands on this screen. The guns are on the ground, below the bottom edge. */
function useScene() {
  const { width, height } = useWindowDimensions();
  const city = Math.min(height * 0.47, width);
  const burstH = height * 0.9;
  const side = Math.min(width * 0.8, height * 0.5);
  return {
    width,
    height,
    city,
    tiles: Math.ceil(width / city - 0.01),
    burstH,
    burstW: burstH / 2,
    side,
    hitLeft: width * HIT_AT.x - side * HIT_ANCHOR.x,
    hitTop: height * HIT_AT.y - side * HIT_ANCHOR.y,
  };
}

const AnimatedImage = Animated.Image;

/** A pre-rendered layer that blinks: opacity only. With motion off it holds `still`. */
function Flash({ blink, animate, style }: { blink: Blink; animate: boolean; style: ImageStyle }) {
  const o = useSharedValue(blink.still);
  useEffect(() => {
    if (!animate) {
      o.set(blink.still);
      return;
    }
    const steps = blink.keys.map(([duration, value]) => withTiming(value, { duration, easing: Easing.out(Easing.quad) }));
    const lit = blink.keys.reduce((sum, [duration]) => sum + duration, 0);
    o.set(0);
    o.set(
      withDelay(
        blink.delay,
        withRepeat(withSequence(...steps, withDelay(BLED_CYCLE_MS - lit, withTiming(0, { duration: 0 }))), -1),
      ),
    );
    return () => cancelAnimation(o);
  }, [o, animate, blink]);
  const fade = useAnimatedStyle(() => ({ opacity: o.get() }));
  if (!animate && blink.still === 0) return null;
  return <AnimatedImage source={SKY[blink.art]} resizeMode="stretch" fadeDuration={0} style={[styles.abs, style, fade]} />;
}

/** The guns' own city, along the bottom of the screen. */
function City() {
  const { city, tiles } = useScene();
  return (
    <View style={{ position: 'absolute', left: 0, bottom: 0, flexDirection: 'row' }}>
      {Array.from({ length: tiles }, (_, i) => (
        <Image key={i} source={CITY[i % CITY.length]} style={{ width: city, height: city }} contentFit="fill" />
      ))}
    </View>
  );
}

function BledSky({ colors, motion }: { colors: Palette; motion: Motion }) {
  const { height, width, burstH, burstW, side, hitLeft, hitTop } = useScene();
  return (
    <>
      <LinearGradient colors={['#0A1030', 'transparent', colors.accentSoft]} locations={[0, 0.5, 1]} style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, { opacity: 0.4 }]}>
        <StarDots tint="#D8E2FF" />
      </View>
      <Flash blink={HIT} animate={motion.animate} style={{ left: hitLeft, top: hitTop, width: side, height: side }} />
      {TRACERS.map((t) => (
        <Flash
          key={t.art}
          blink={t}
          animate={motion.animate}
          style={{ left: t.gun * width - burstW / 2, top: height + 12 - burstH, width: burstW, height: burstH }}
        />
      ))}
      <City />
    </>
  );
}

/**
 * Theme decoration behind a screen's content (star skies, a soft accent glow). Render it as the first child of
 * a screen's root view; it draws nothing for themes without a backdrop. Animates only on the focused screen and
 * stays still when the system asks for reduced motion, or with `still` (a copy, such as the status-bar band).
 */
export function Backdrop({ still = false }: { still?: boolean }) {
  const colors = useColors();
  const focused = useIsFocused();
  const reduceMotion = useReducedMotion();
  if (colors.backdrop === 'none') return null;
  const animate = !still && focused && !reduceMotion;
  // A still copy matches the live sky between twinkles (reduced motion keeps the live sky fully on, so copy that).
  const motion = { animate, idle: still && !reduceMotion ? TWINKLE_REST : 1 };
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {colors.backdrop === 'stars' ? (
        <Stars colors={colors} motion={motion} />
      ) : colors.backdrop === 'night' ? (
        <NightSky colors={colors} motion={motion} />
      ) : colors.backdrop === 'bled' ? (
        <BledSky colors={colors} motion={motion} />
      ) : (
        <LinearGradient
          colors={[colors.accentSoft, 'transparent']}
          locations={[0, 0.45]}
          start={{ x: 0.2, y: 0 }}
          end={{ x: 0.8, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  abs: { position: 'absolute' },
  center: { position: 'absolute', left: 0, top: 0 },
  meteorHead: {
    position: 'absolute',
    right: -1,
    top: -1,
    width: 4,
    height: 4,
    borderRadius: 2,
    shadowOpacity: 1,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 0 },
    elevation: 0,
  },
});
