import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useIsFocused } from 'expo-router';
import { Fragment, useEffect } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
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
  type SharedValue,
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
 * Bled's night: a few skyscrapers under air defence. Guns on the ground, out of frame, fan red
 * tracers up into the sky, interceptors climb on their smoke, and flare clusters hang where they hit. Motion stays in the first
 * seconds of the shared cycle.
 */

/**
 * The skyline: one long panorama of towers, cut into 200 x 200 tiles. A phone only reaches the first; wider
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
const CITY_W = 200;
const CITY_H = 200;
const FX = {
  blast: require('../../../assets/sky/blast.png'),
  fire: require('../../../assets/sky/fire.png'),
  flare: require('../../../assets/sky/flare.png'),
  smoke: require('../../../assets/sky/smoke.png'),
  tracer: require('../../../assets/sky/tracer.png'),
};

/** A square sprite of `size` points centred on (x, y). */
function Sprite({ art, x = 0, y = 0, size }: { art: keyof typeof FX; x?: number; y?: number; size: number }) {
  return <Image source={FX[art]} style={{ position: 'absolute', left: x - size / 2, top: y - size / 2, width: size, height: size }} contentFit="contain" />;
}

/** A tracer's streak: its bright head sits on (0, 0) and the tail trails back along `angle`. */
const STREAK_W = 22;
const STREAK_H = (STREAK_W * 48) / 264;
const STREAK_HEAD = (STREAK_W * 238) / 264;
function Streak({ angle }: { angle: number }) {
  return (
    <View style={{ position: 'absolute', left: -STREAK_HEAD, top: -STREAK_H / 2, width: STREAK_W, height: STREAK_H, transformOrigin: [STREAK_HEAD, STREAK_H / 2, 0], transform: [{ rotate: `${angle}deg` }] }}>
      <Image source={FX.tracer} style={{ width: STREAK_W, height: STREAK_H }} contentFit="fill" />
    </View>
  );
}

/** Where the city stands on this screen, how many tiles span the width, and where the unseen guns are. */
function useCity() {
  const { width, height } = useWindowDimensions();
  const h = Math.min(height * 0.47, width * (CITY_H / CITY_W));
  const tile = CITY_W * (h / CITY_H);
  const tiles = Math.ceil(width / tile - 0.01);
  // Below the bottom edge: the guns stand on the ground, somewhere out of frame.
  const guns = [
    { x: width * 0.24, y: height + 12 },
    { x: width * 0.74, y: height + 12 },
  ];
  return { width, height, h, tile, tiles, guns };
}

/** A burst: which gun, the middle of its fan (degrees, up is -90) and when in the cycle it opens. */
type Burst = { gun: 0 | 1; aim: number; delay: number; every: number };
const BURSTS: readonly Burst[] = [
  { gun: 0, aim: -76, delay: 300, every: CYCLE_MS },
  { gun: 1, aim: -105, delay: 2400, every: CYCLE_MS },
];
/** A gun is twin-barrelled: each burst is two even rows of rounds, side by side, on one straight line. */
const BARRELS = [-4, 4] as const;
const ROUNDS = Array.from({ length: 11 }, (_, i) => i);
const ROUND_GAP_MS = 85;
const FLIGHT_MS = 1150;
const SPARK_MS = 300;
const BURST_MS = ROUND_GAP_MS * (ROUNDS.length - 1) + FLIGHT_MS + SPARK_MS;

function Round({ t, i, x, y, angle, reach }: { t: SharedValue<number>; i: number; x: number; y: number; angle: number; reach: number }) {
  const rad = (angle * Math.PI) / 180;
  const dx = Math.cos(rad) * reach;
  const dy = Math.sin(rad) * reach;
  const start = i * ROUND_GAP_MS;
  // Constant speed, so the gaps in the row stay equal.
  const round = useAnimatedStyle(() => {
    const k = (t.get() - start) / FLIGHT_MS;
    const at = Math.min(1, Math.max(0, k));
    return { opacity: k > 0 && k < 1 ? Math.min(1, (1 - k) * 3) : 0, transform: [{ translateX: dx * at }, { translateY: dy * at }] };
  });
  // The round destroys itself at the end of its range: a small shell of sparks.
  const spark = useAnimatedStyle(() => {
    const k = Math.min(1, Math.max(0, (t.get() - start - FLIGHT_MS) / SPARK_MS));
    return { opacity: k > 0 && k < 1 ? Math.min(1, (1 - k) * 1.8) : 0, transform: [{ scale: 0.3 + (1 - (1 - k) * (1 - k)) * 0.8 }] };
  });
  return (
    <>
      <Animated.View style={[{ position: 'absolute', left: x, top: y }, round]}>
        <Streak angle={angle} />
      </Animated.View>
      <Animated.View style={[{ position: 'absolute', left: x + dx, top: y + dy }, spark]}>
        <Sprite art="blast" size={18} />
      </Animated.View>
    </>
  );
}

function GunBurst({ burst }: { burst: Burst }) {
  const { height, guns } = useCity();
  const { x, y } = guns[burst.gun];
  /** Milliseconds into the burst; 0 (at rest) hidden. */
  const t = useSharedValue(0);
  useEffect(() => {
    t.set(0);
    t.set(
      withDelay(
        burst.delay,
        withRepeat(withSequence(withTiming(BURST_MS, { duration: BURST_MS, easing: Easing.linear }), withDelay(burst.every - BURST_MS, withTiming(0, { duration: 0 }))), -1),
      ),
    );
    return () => cancelAnimation(t);
  }, [t, burst]);
  return (
    <>
      {BARRELS.map((side) => {
        // Each barrel sits a few points to the side of the aim.
        const across = ((burst.aim + 90) * Math.PI) / 180;
        return ROUNDS.map((i) => (
          <Round key={`${side}-${i}`} t={t} i={i} x={x + Math.cos(across) * side} y={y + Math.sin(across) * side} angle={burst.aim} reach={height * 0.82} />
        ));
      })}
    </>
  );
}

/**
 * An interceptor going after an incoming missile: where it is launched, the point it bends through, where the
 * two meet, and where the incoming one comes from. A hit burns it up; a miss bursts short and lets it by.
 */
type Point = readonly [number, number];
type Launch = { from: Point; via: Point; to: Point; enemy: Point; hit: boolean; delay: number; every: number };
const LAUNCHES: readonly Launch[] = [
  { from: [0.2, 0.86], via: [0.2, 0.4], to: [0.66, 0.3], enemy: [1.12, 0.12], hit: true, delay: 900, every: CYCLE_MS },
  { from: [0.86, 0.84], via: [0.9, 0.46], to: [0.34, 0.22], enemy: [-0.12, 0.1], hit: false, delay: 4800, every: CYCLE_MS },
  { from: [0.62, 0.92], via: [0.66, 0.5], to: [0.3, 0.36], enemy: [-0.12, 0.2], hit: true, delay: CYCLE_MS + 3200, every: 2 * CYCLE_MS },
];
const LAUNCH_MS = 1700;
const AFTER_MS = 3200;
const PUFFS = Array.from({ length: 18 }, (_, i) => i / 18);
/** Burning wreckage: how far each piece is thrown sideways and up, how far it sinks, and its size. */
const DEBRIS: readonly (readonly [number, number, number, number])[] = [
  [-46, -30, 150, 20],
  [38, -22, 175, 16],
  [-18, -46, 120, 13],
  [62, -8, 120, 12],
  [8, -6, 205, 22],
  [-70, -6, 105, 10],
  [22, -52, 150, 9],
];

function bend(a: number, b: number, c: number, k: number): number {
  'worklet';
  return (1 - k) * (1 - k) * a + 2 * (1 - k) * k * b + k * k * c;
}

/** One puff of the smoke trail: appears as the missile passes its place, then swells and thins out. */
function Puff({ t, at, a, b, c }: { t: SharedValue<number>; at: number; a: Point; b: Point; c: Point }) {
  const x = bend(a[0], b[0], c[0], at);
  const y = bend(a[1], b[1], c[1], at);
  const style = useAnimatedStyle(() => {
    const age = t.get() - at;
    return { opacity: age <= 0 ? 0 : Math.max(0, 0.75 - age * 0.48) * Math.min(1, Math.max(0, 2 - t.get()) * 1.5), transform: [{ scale: 0.5 + Math.max(0, age) * 1.3 }] };
  });
  return (
    <Animated.View style={[{ position: 'absolute', left: x, top: y }, style]}>
      <Sprite art="smoke" size={22} />
    </Animated.View>
  );
}

/** One burning piece: thrown out, then sinking slowly with its flame streaming back, flickering out. */
function Debris({ t, piece, seed }: { t: SharedValue<number>; piece: (typeof DEBRIS)[number]; seed: number }) {
  const [dx, dy, sink, size] = piece;
  const style = useAnimatedStyle(() => {
    const k = Math.min(1, Math.max(0, t.get() - 1));
    const out = 1 - (1 - k) * (1 - k);
    const flicker = 0.8 + 0.2 * Math.sin(k * 90 + seed * 2);
    return {
      opacity: k <= 0 || k >= 1 ? 0 : Math.min(1, (1 - k) * 2.2) * flicker,
      transform: [{ translateX: dx * out }, { translateY: dy * out + sink * k * k }],
    };
  });
  // The flame trails behind the way the piece is going, which turns downward as it falls.
  const flame = useAnimatedStyle(() => {
    const k = Math.min(1, Math.max(0, t.get() - 1));
    return { transform: [{ rotate: `${(Math.atan2(dy * 2 * (1 - k) + sink * 2 * k, dx * 2 * (1 - k)) * 180) / Math.PI}deg` }] };
  });
  return (
    <Animated.View style={[{ position: 'absolute', left: 0, top: 0 }, style]}>
      <Animated.View style={[{ position: 'absolute', left: 0, top: 0 }, flame]}>
        <Streak angle={0} />
        <Streak angle={4} />
      </Animated.View>
      <Sprite art="flare" size={size * 1.7} />
    </Animated.View>
  );
}

function Interceptor({ launch }: { launch: Launch }) {
  const { width, height } = useWindowDimensions();
  /** 0..1 is the climb, 1..2 the flares, 0 (at rest) hidden. */
  const t = useSharedValue(0);
  useEffect(() => {
    t.set(0);
    t.set(
      withDelay(
        launch.delay,
        withRepeat(
          withSequence(
            withTiming(1, { duration: LAUNCH_MS, easing: Easing.in(Easing.quad) }),
            withTiming(2, { duration: AFTER_MS, easing: Easing.linear }),
            withDelay(launch.every - LAUNCH_MS - AFTER_MS, withTiming(0, { duration: 0 })),
          ),
          -1,
        ),
      ),
    );
    return () => cancelAnimation(t);
  }, [t, launch]);
  const a: Point = [launch.from[0] * width, launch.from[1] * height];
  const b: Point = [launch.via[0] * width, launch.via[1] * height];
  const c: Point = [launch.to[0] * width, launch.to[1] * height];
  const head = useAnimatedStyle(() => {
    const k = Math.min(1, t.get());
    return { opacity: t.get() === 0 || t.get() >= 1 ? 0 : 1, transform: [{ translateX: bend(a[0], b[0], c[0], k) }, { translateY: bend(a[1], b[1], c[1], k) }] };
  });
  // The incoming missile: nose first towards the meeting point, and on past it if the interceptor misses.
  const e: Point = [launch.enemy[0] * width, launch.enemy[1] * height];
  const heading = (Math.atan2(c[1] - e[1], c[0] - e[0]) * 180) / Math.PI;
  const incoming = useAnimatedStyle(() => {
    const k = t.get();
    const gone = launch.hit ? k >= 1 : k >= 1.45;
    return { opacity: k === 0 || gone ? 0 : 1, transform: [{ translateX: e[0] + (c[0] - e[0]) * k }, { translateY: e[1] + (c[1] - e[1]) * k }] };
  });
  // A hit: a white flash, a short spray of sparks, then smoke and wreckage. A miss: a small grey knot of smoke.
  const flash = useAnimatedStyle(() => {
    const k = Math.min(1, Math.max(0, (t.get() - 1) / 0.22));
    return { opacity: k <= 0 || k >= 1 ? 0 : 1 - k * k, transform: [{ scale: 0.4 + (1 - (1 - k) * (1 - k)) * 0.9 }] };
  });
  const spray = useAnimatedStyle(() => {
    const k = Math.min(1, Math.max(0, (t.get() - 1) / 0.28));
    return { opacity: k <= 0 || k >= 1 ? 0 : 1 - k, transform: [{ scale: 0.3 + (1 - (1 - k) * (1 - k)) * 0.8 }] };
  });
  const cloud = useAnimatedStyle(() => {
    const k = Math.min(1, Math.max(0, t.get() - 1));
    return { opacity: k <= 0 ? 0 : Math.min(1, k * 7) * (1 - k), transform: [{ translateY: -k * 12 }, { scale: 0.5 + Math.min(1, k * 3) * 0.5 + k * 0.5 }] };
  });
  const spot = { position: 'absolute', left: c[0], top: c[1] } as const;
  return (
    <>
      {PUFFS.map((at) => (
        <Puff key={at} t={t} at={at} a={a} b={b} c={c} />
      ))}
      <Animated.View style={[{ position: 'absolute', left: 0, top: 0 }, incoming]}>
        <View style={{ position: 'absolute', left: 0, top: 0, transform: [{ rotate: `${heading}deg` }] }}>
          <View style={{ position: 'absolute', left: -13, top: -2, width: 14, height: 4, borderRadius: 2, backgroundColor: '#8D89A6' }} />
          <Sprite art="flare" x={-15} size={15} />
        </View>
      </Animated.View>
      <Animated.View style={[{ position: 'absolute', left: 0, top: 0 }, head]}>
        <Sprite art="flare" size={28} />
      </Animated.View>
      <Animated.View style={[spot, cloud]}>
        <Sprite art="smoke" size={launch.hit ? 92 : 44} />
        <Sprite art="smoke" x={launch.hit ? 22 : 9} y={launch.hit ? 10 : 4} size={launch.hit ? 58 : 30} />
      </Animated.View>
      {launch.hit ? (
        <>
          <Animated.View style={[spot, spray]}>
            <Sprite art="blast" size={130} />
          </Animated.View>
          <Animated.View style={[spot, flash]}>
            <Sprite art="fire" size={190} />
          </Animated.View>
          <View style={spot}>
            {DEBRIS.map((piece, i) => (
              <Debris key={i} t={t} piece={piece} seed={i} />
            ))}
          </View>
        </>
      ) : (
        <Animated.View style={[spot, flash]}>
          <Sprite art="fire" size={46} />
        </Animated.View>
      )}
    </>
  );
}

/** The guns' own city, along the bottom of the screen. */
function City() {
  const { h, tile, tiles } = useCity();
  return (
    <View style={{ position: 'absolute', left: 0, bottom: 0, flexDirection: 'row' }}>
      {Array.from({ length: tiles }, (_, i) => (
        <Image key={i} source={CITY[i % CITY.length]} style={{ width: tile, height: h }} contentFit="fill" />
      ))}
    </View>
  );
}

/** With motion off, one moment of the night held still: tracers, smoke where something was hit, wreckage falling. */
function Aftermath() {
  const { width, height, guns } = useCity();
  /** Gun, angle and how far up the row has got. */
  const rows: readonly (readonly [0 | 1, number, number])[] = [
    [0, -82, 0.66],
    [1, -110, 0.8],
  ];
  /** Wreckage: place, the way it is falling and size. */
  const wreck: readonly (readonly [number, number, number, number])[] = [
    [0.6, 0.37, 112, 18],
    [0.71, 0.39, 72, 14],
    [0.67, 0.425, 92, 20],
    [0.76, 0.35, 56, 10],
  ];
  return (
    <>
      {rows.map(([gun, angle, to]) => {
        const rad = (angle * Math.PI) / 180;
        const across = ((angle + 90) * Math.PI) / 180;
        return BARRELS.map((side) =>
          Array.from({ length: 5 }, (_, i) => {
            const reach = height * 0.82 * (to - i * 0.065);
            return (
              <View
                key={`${gun}-${side}-${i}`}
                style={{ position: 'absolute', left: guns[gun].x + Math.cos(across) * side + Math.cos(rad) * reach, top: guns[gun].y + Math.sin(across) * side + Math.sin(rad) * reach }}>
                <Streak angle={angle} />
              </View>
            );
          }),
        );
      })}
      <Sprite art="smoke" x={width * 0.68} y={height * 0.33} size={96} />
      {wreck.map(([fx, fy, angle, size], i) => (
        <View key={i} style={{ position: 'absolute', left: fx * width, top: fy * height }}>
          <Streak angle={angle} />
          <Sprite art="flare" size={size * 1.7} />
        </View>
      ))}
    </>
  );
}

function BledSky({ colors, motion }: { colors: Palette; motion: Motion }) {
  return (
    <>
      <LinearGradient colors={['#0A1030', 'transparent', colors.accentSoft]} locations={[0, 0.5, 1]} style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, { opacity: 0.4 }]}>
        <StarDots tint="#D8E2FF" />
      </View>
      {motion.animate ? null : (
        <View style={[StyleSheet.absoluteFill, { opacity: 0.7 }]}>
          <Aftermath />
        </View>
      )}
      {motion.animate ? BURSTS.map((b, i) => <GunBurst key={i} burst={b} />) : null}
      <City />
      {motion.animate ? (
        <>
          {LAUNCHES.map((l, i) => (
            <Interceptor key={i} launch={l} />
          ))}
        </>
      ) : null}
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
