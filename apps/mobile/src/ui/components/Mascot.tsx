import { Image } from 'expo-image';
import { usePathname } from 'expo-router';
import { useEffect, useState } from 'react';
import { Animated as RNAnimated, AppState, StyleSheet, View } from 'react-native';
import { GestureDetector, useCompetingGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { useLite, useMascot } from '@/core';

import { useChromeStyle, useShowsMini } from '../chrome';
import { CHROME_GAP, isDocked, LIBRARY_RAIL_HEIGHT, LIBRARY_TRACK_HEIGHT } from '../chrome-geometry';
import { haptics } from '../haptics';
import { useIsWide, useScreenShape } from '../layout';
import { isIosWeb } from '../platform';
import { useTabPosition } from '../tab-position';
import { space, useColors } from '../theme';

// Every picture stays mounted and the one shown is picked on the UI thread (a shared value), so changing her
// expression - the kick while she dangles, a blink - never re-renders React.
const ART = {
  listen: require('../../../assets/mascot/listen.png'),
  sleep: require('../../../assets/mascot/sleep.png'),
  angry: require('../../../assets/mascot/angry.png'),
  held0: require('../../../assets/mascot/held0.png'),
  held1: require('../../../assets/mascot/held1.png'),
  held2: require('../../../assets/mascot/held2.png'),
  ouch: require('../../../assets/mascot/ouch.png'),
  drowsy: require('../../../assets/mascot/drowsy.png'),
  awake: require('../../../assets/mascot/awake.png'),
  blink: require('../../../assets/mascot/blink.png'),
  curious: require('../../../assets/mascot/curious.png'),
};
const SHADOW = require('../../../assets/mascot/shadow.png');
const LEG_SHADOW = require('../../../assets/mascot/shadow-legs.png');
type Look = keyof typeof ART;
const LOOKS = Object.keys(ART) as Look[];
const IDX = Object.fromEntries(LOOKS.map((name, i) => [name, i])) as Record<Look, number>;

const WIDTH = 88;
/** The artwork is 300 x 420; she sits on the line 72.8% of the way down and her legs hang below it. */
const HEIGHT = Math.round((WIDTH * 420) / 300);
const SEAT = Math.round(HEIGHT * 0.728);
const SULK_MS = 1600;
/** The kick while she dangles (frames of IDX), and how long each frame of it shows. */
const KICK = [IDX.held1, IDX.held0, IDX.held2, IDX.held0];
const KICK_MS = 120;

/** Gravity in dp/s^2: a drop of 100dp takes about 0.3s. */
const GRAVITY = 2200;
/** Lifted less than this she just settles back (no overshoot, no fall). */
const SETTLE_LIFT = 20;
/** Dropped from at least this high she lands on her backside: the ouch pose and a jolt of the mini player. */
const OUCH_LIFT = 70;
const MAX_LIFT = 300;
const OUCH_MS = 1500;

/** How much of the top of her shows over the Library's chips (down to just under the eyes), and how long she takes. */
const PEEK = 55;
/** In the Silver theme she stands behind the metal frame of the docked chips: her whole face and shoulders. */
const PEEK_FRAME = 76;
const AWAY_MS = 260;
const TAB_PATHS = ['/', '/search', '/library'];

const SETTLE = { damping: 26, stiffness: 240, overshootClamping: true };

type Idle = 'sleep' | 'drowsy' | 'awake' | 'blink' | 'curious';
/**
 * What she does while the music is paused, as a slow random walk: she dozes for a good while, stirs, looks around
 * with her eyes open, blinks now and then, sometimes tilts her head at whoever is holding the phone, and in the end
 * nods off again. Returns how long to stay in a state and where to go next.
 */
function idleStep(state: Idle, rounds: number): { ms: number; next: Idle } {
  const span = (a: number, b: number) => a + Math.random() * (b - a);
  const roll = Math.random();
  switch (state) {
    case 'sleep':
      return { ms: span(6000, 14000), next: 'drowsy' };
    case 'drowsy':
      return { ms: span(700, 1200), next: roll < 0.65 ? 'awake' : 'sleep' };
    case 'blink':
      return { ms: span(130, 180), next: 'awake' };
    case 'curious':
      return { ms: span(1800, 3200), next: roll < 0.5 ? 'blink' : 'awake' };
    case 'awake': {
      // The longer she has been up, the likelier she gets sleepy.
      const tired = Math.min(0.6, 0.1 * rounds);
      const next: Idle = roll < tired ? 'drowsy' : roll < tired + (1 - tired) * 0.6 ? 'blink' : 'curious';
      return { ms: span(1800, 4200), next };
    }
  }
}

/** Runs the idle walk into `rest` until cancelled. */
function startIdle(rest: SharedValue<number>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let rounds = 0;
  const run = (state: Idle) => {
    rest.set(IDX[state]);
    if (state === 'sleep') rounds = 0;
    if (state === 'awake') rounds += 1;
    const { ms, next } = idleStep(state, rounds);
    timer = setTimeout(() => run(next), ms);
  };
  // She has just stopped listening: she looks up first.
  run('awake');
  return () => clearTimeout(timer);
}

/** True while the app is in the foreground: nothing idles in the background. */
function useAppActive() {
  const [active, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setActive(s === 'active'));
    return () => sub.remove();
  }, []);
  return active;
}

/** Where she is between her seat on the player and the Library's chips. */
function useAway() {
  // The Library's section chips sit where her legs would hang, so there she only peeks over them. A wide or short
  // (landscape) window has no chips over the player: she stays on her seat.
  const pathname = usePathname();
  const wide = useIsWide();
  const { short } = useScreenShape();
  const chips = !wide && !short;
  const onLibrary = chips && pathname === '/library';
  // The route only changes once a page has landed, so over the tab pager she follows its live position instead and
  // moves with the swipe. Elsewhere (stack screens, the wide layout, the unpaged iOS web) the route drives her.
  const { position, index: libraryTab } = useTabPosition('library');
  const follows = chips && !isIosWeb && libraryTab >= 0 && TAB_PATHS.includes(pathname);
  /** 0 sitting on the player, 1 gone behind the Library's chips. */
  const away = useSharedValue(onLibrary ? 1 : 0);
  useEffect(() => {
    away.set(withTiming(onLibrary ? 1 : 0, { duration: AWAY_MS, easing: Easing.inOut(Easing.cubic) }));
  }, [away, onLibrary]);
  useEffect(() => {
    if (!follows) return;
    const id = position.addListener(({ value }) => away.set(Math.max(0, 1 - Math.abs(value - libraryTab))));
    return () => position.removeListener(id);
  }, [away, follows, position, libraryTab]);
  return { onLibrary, follows, position, away };
}

/**
 * Tiny Bled sitting on the mini player with her legs over the edge (a setting, with any theme): eyes closed with the
 * music; while it is paused she dozes, wakes, blinks and looks curiously at you; cross if you poke her. Pick her up
 * and she kicks; let go of a small lift and she settles back, let go from high up and she falls, lands on her
 * backside (the mini player jolts) and sulks for a moment. All motion runs on the UI thread. Decoration, so
 * screen readers skip her. In the Library, where her
 * legs would cover the section chips, she sinks away and peeks over them instead: hair and eyes.
 * `bump` is the mini player's jolt (dp, vertical) when she lands hard.
 */
export function Mascot({ playing, bump }: { playing: boolean; bump: SharedValue<number> }) {
  const lite = useLite();
  const enabled = useMascot() && !lite;
  const floating = !isDocked(useChromeStyle());
  const { onLibrary, follows, position, away } = useAway();
  const active = useAppActive();
  const visible = enabled && !onLibrary;
  const sink = useAnimatedStyle(() => ({ opacity: 1 - Math.min(1, away.get() * 1.6), transform: [{ translateY: away.get() * 24 }] }));

  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const swing = useSharedValue(0);
  const shake = useSharedValue(0);
  /** 1 on landing, then back to 0: the body squashes on its seat. */
  const squash = useSharedValue(0);
  const grabbed = useSharedValue(false);
  /** The finger's last vertical velocity (the end event carries none). */
  const fingerVy = useSharedValue(0);
  /** 1 from the grab until she has landed again: legs kick, shadow of the legs is off. */
  const dangling = useSharedValue(0);
  const kick = useSharedValue(0);
  const angry = useSharedValue(0);
  const ouch = useSharedValue(0);
  /** The picture while nothing else holds her: listening, or the idle walk. */
  const rest = useSharedValue(playing ? IDX.listen : IDX.sleep);

  // Listening, or the idle walk. Nothing runs while she is hidden (theme, Library) or the app is in the background.
  useEffect(() => {
    if (!visible || !active) return;
    if (playing) {
      rest.set(IDX.listen);
      return;
    }
    return startIdle(rest);
  }, [visible, active, playing, rest]);

  const look = useDerivedValue(() => {
    if (ouch.get() > 0.5) return IDX.ouch;
    if (dangling.get() > 0.5) return KICK[Math.floor(kick.get()) % KICK.length];
    if (angry.get() > 0.5) return IDX.angry;
    return rest.get();
  });

  const land = (lift: number, speed: number) => {
    'worklet';
    dangling.set(0);
    cancelAnimation(kick);
    const k = Math.max(0.25, Math.min(1, (speed - 250) / 700));
    squash.set(withSequence(withTiming(k, { duration: 70 }), withTiming(-0.35 * k, { duration: 110 }), withTiming(0, { duration: 140 })));
    if (lift < OUCH_LIFT) {
      scheduleOnRN(haptics.tap);
      return;
    }
    ouch.set(withSequence(withTiming(1, { duration: 0 }), withDelay(OUCH_MS, withTiming(0, { duration: 0 }))));
    bump.set(
      withSequence(
        withTiming(3.5 * k, { duration: 55 }),
        withTiming(-2 * k, { duration: 75 }),
        withTiming(1.2 * k, { duration: 75 }),
        withTiming(0, { duration: 90 }),
      ),
    );
    scheduleOnRN(haptics.press);
  };

  const release = (vy: number) => {
    'worklet';
    const y0 = y.get();
    const lift = -y0;
    if (lift < SETTLE_LIFT) {
      // A small lift: back onto the seat without ever dipping below it.
      dangling.set(0);
      cancelAnimation(kick);
      x.set(withSpring(0, SETTLE));
      y.set(withSpring(0, SETTLE));
      swing.set(withSpring(0, { damping: 14, stiffness: 160 }));
      return;
    }
    // Free fall from y0 with the finger's velocity: y(t) = y0 + v0 t + g t^2 / 2, so she accelerates all the way down.
    const v0 = Math.max(-700, Math.min(900, vy));
    const fall = (-v0 + Math.sqrt(v0 * v0 + 2 * GRAVITY * lift)) / GRAVITY;
    const ease = (t: number) => {
      'worklet';
      const s = t * fall;
      return (v0 * s + 0.5 * GRAVITY * s * s) / lift;
    };
    x.set(withTiming(0, { duration: fall * 1000, easing: Easing.inOut(Easing.quad) }));
    swing.set(withTiming(0, { duration: fall * 1000, easing: Easing.out(Easing.quad) }));
    y.set(
      withTiming(0, { duration: fall * 1000, easing: ease }, (finished) => {
        'worklet';
        if (finished) land(lift, v0 + GRAVITY * fall);
      }),
    );
  };

  const pan = usePanGesture({
    minDistance: 6,
    onActivate: () => {
      'worklet';
      grabbed.set(true);
      cancelAnimation(x);
      cancelAnimation(y);
      cancelAnimation(swing);
      cancelAnimation(angry);
      cancelAnimation(ouch);
      cancelAnimation(squash);
      angry.set(0);
      ouch.set(0);
      squash.set(0);
      dangling.set(1);
      kick.set(0);
      kick.set(withRepeat(withTiming(KICK.length, { duration: KICK_MS * KICK.length, easing: Easing.linear }), -1));
      scheduleOnRN(haptics.tap);
    },
    onUpdate: (e) => {
      'worklet';
      x.set(e.translationX);
      fingerVy.set(e.velocityY);
      y.set(Math.max(-MAX_LIFT, Math.min(8, e.translationY)));
      // She hangs from where she is held, so the body trails behind the finger (smoothed by hand: no animation
      // per touch event).
      const lean = Math.max(-28, Math.min(28, -e.velocityX / 45));
      swing.set(swing.get() + (lean - swing.get()) * 0.2);
    },
    onFinalize: () => {
      'worklet';
      if (!grabbed.get()) return;
      grabbed.set(false);
      release(fingerVy.get());
    },
  });
  const tap = useTapGesture({
    onDeactivate: () => {
      'worklet';
      // Not while she is in the air or sulking over a bump.
      if (dangling.get() > 0.5 || ouch.get() > 0.5) return;
      angry.set(withSequence(withTiming(1, { duration: 0 }), withDelay(SULK_MS, withTiming(0, { duration: 0 }))));
      const step = (v: number) => {
        'worklet';
        return withTiming(v, { duration: 55 });
      };
      shake.set(withSequence(step(-4), step(4), step(-3), step(3), step(0)));
      scheduleOnRN(haptics.tap);
    },
  });
  const gesture = useCompetingGestures(pan, tap);

  const body = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() + shake.get() }, { translateY: y.get() }, { rotate: `${swing.get()}deg` }],
  }));
  // Lands on her backside: squashed on the seat.
  const squashed = useAnimatedStyle(() => ({
    transform: [{ scaleX: 1 + 0.07 * squash.get() }, { scaleY: 1 - 0.1 * squash.get() }],
  }));
  // The shadow stays on the glass, and thins and shrinks as she is lifted away from it.
  const shadow = useAnimatedStyle(() => {
    const lift = Math.min(1, Math.max(0, -y.get()) / 140);
    return { opacity: 1 - lift * 0.75, transform: [{ translateX: x.get() }, { scale: 1 - lift * 0.45 }] };
  });
  // Her legs only cast on the glass while they hang against it (not flopped out after a fall).
  const legShadow = useAnimatedStyle(() => ({ opacity: dangling.get() > 0.5 || ouch.get() > 0.5 ? 0 : 1 }));

  if (!enabled) return null;

  return (
    <>
    {/* Animated only notifies listeners of a node some view is bound to, and not every tab bar binds the position. */}
    {follows ? <RNAnimated.View pointerEvents="none" style={[styles.probe, { transform: [{ translateX: position }] }]} /> : null}
    {/* The floating styles' chips lie in one pill track a gap above the player. The docked ones draw her themselves
        (`DockedPeek`), behind their chips. */}
    {floating ? <Peek shown={onLibrary && active} away={away} at={{ top: -(CHROME_GAP + LIBRARY_TRACK_HEIGHT + PEEK) }} height={PEEK} /> : null}
    <Animated.View
      pointerEvents={onLibrary ? 'none' : 'box-none'}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      style={[styles.seat, sink]}>
      <Animated.View pointerEvents="none" style={[styles.shadow, shadow]}>
        <Image source={SHADOW} style={styles.frame} contentFit="contain" />
        <Animated.View style={[styles.frame, legShadow]}>
          <Image source={LEG_SHADOW} style={styles.frame} contentFit="contain" />
        </Animated.View>
      </Animated.View>
      <GestureDetector gesture={gesture}>
        <Animated.View style={[styles.body, body]}>
          {/* The pictures take no touches: a browser would start dragging the image itself. All frames stay mounted:
              swapping the source would blink while the next one decodes. */}
          <Animated.View pointerEvents="none" style={[styles.art, squashed]}>
            {LOOKS.map((name) => (
              <Frame key={name} source={ART[name]} index={IDX[name]} look={look} />
            ))}
          </Animated.View>
        </Animated.View>
      </GestureDetector>
    </Animated.View>
    </>
  );
}

/**
 * Her peek for the docked navigation styles, drawn by the Library's rail behind its chips. The chips are loose there, so
 * cut off at their top edge she would hang in the air wherever a gap is under her: she goes on down behind them to the
 * bar's own edge instead. Silver's row is a framed plate, so there she ends at the frame.
 */
export function DockedPeek() {
  const lite = useLite();
  const enabled = useMascot() && !lite;
  const showsMini = useShowsMini();
  const silver = useColors().silver;
  const active = useAppActive();
  const { onLibrary, away } = useAway();
  if (!enabled || !showsMini) return null;
  const shown = onLibrary && active;
  return silver ? (
    <Peek shown={shown} away={away} at={{ bottom: LIBRARY_RAIL_HEIGHT }} height={PEEK_FRAME} />
  ) : (
    <Peek shown={shown} away={away} at={{ bottom: 0 }} height={LIBRARY_RAIL_HEIGHT - space.sm + PEEK} />
  );
}

/** Her hair and eyes over the top edge of the Library's chips, rising from behind them, with a blink now and then. */
function Peek({ shown, away, at, height }: { shown: boolean; away: SharedValue<number>; at: { top: number } | { bottom: number }; height: number }) {
  const blink = useSharedValue(0);
  useEffect(() => {
    if (!shown) return;
    // Reanimated's withDelay requests a frame for every tick of the wait. Sleep between blinks.
    let timer: ReturnType<typeof setTimeout>;
    function schedule(closed: boolean) {
      timer = setTimeout(() => {
        blink.set(closed ? 0 : 1);
        schedule(!closed);
      }, closed ? 150 : 3200);
    }
    schedule(false);
    return () => {
      clearTimeout(timer);
      blink.set(0);
    };
  }, [blink, shown]);
  // Rises in the second half of the way, once the sitting figure has faded.
  const rise = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - Math.max(0, away.get() * 2 - 1)) * height }] }));
  const shut = useAnimatedStyle(() => ({ opacity: blink.get() }));
  const open = useAnimatedStyle(() => ({ opacity: 1 - blink.get() }));
  return (
    <View pointerEvents="none" aria-hidden style={[styles.peek, at, { height }]}>
      <Animated.View style={[styles.art, rise]}>
        <Animated.View style={[styles.frame, open]}>
          <Image source={ART.awake} style={styles.frame} contentFit="contain" />
        </Animated.View>
        <Animated.View style={[styles.frame, shut]}>
          <Image source={ART.blink} style={styles.frame} contentFit="contain" />
        </Animated.View>
      </Animated.View>
    </View>
  );
}

/** One picture of her: visible only while it is the current look. */
function Frame({ source, index, look }: { source: number; index: number; look: SharedValue<number> }) {
  const style = useAnimatedStyle(() => ({ opacity: look.get() === index ? 1 : 0 }));
  return (
    <Animated.View style={[styles.frame, style]}>
      <Image source={source} style={styles.frame} contentFit="contain" />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // Left of the play button, where a title rarely reaches, so her legs cover neither text nor controls.
  seat: { position: 'absolute', right: 96, top: -SEAT, width: WIDTH, height: HEIGHT, zIndex: 1 },
  probe: { position: 'absolute', width: 0, height: 0 },
  peek: { position: 'absolute', right: 96, width: WIDTH, overflow: 'hidden' },
  shadow: { ...StyleSheet.absoluteFill, transformOrigin: '50% 73%' },
  // Squashes around the line she sits on.
  art: { width: WIDTH, height: HEIGHT, transformOrigin: '50% 73%' },
  // Turns around the top of her head, like something held by the scruff. It ends at the seat: taps where her legs
  // hang belong to the mini player's buttons (Cast sits right under her).
  // The faint background is for Android, where the gesture handler lets touches fall through a view without one.
  body: { width: WIDTH, height: SEAT, transformOrigin: `50% ${Math.round(HEIGHT * 0.25)}px`, backgroundColor: 'rgba(0,0,0,0.004)' },
  frame: { ...StyleSheet.absoluteFill },
});
