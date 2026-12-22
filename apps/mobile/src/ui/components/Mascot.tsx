import { Image } from 'expo-image';
import { usePathname } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector, useCompetingGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { haptics } from '../haptics';
import { useColors } from '../theme';

const ART = {
  listen: require('../../../assets/mascot/listen.png'),
  sleep: require('../../../assets/mascot/sleep.png'),
  angry: require('../../../assets/mascot/angry.png'),
  held0: require('../../../assets/mascot/held0.png'),
  held1: require('../../../assets/mascot/held1.png'),
  held2: require('../../../assets/mascot/held2.png'),
};
const SHADOW = require('../../../assets/mascot/shadow.png');
const LEG_SHADOW = require('../../../assets/mascot/shadow-legs.png');
type Look = keyof typeof ART;
const LOOKS = Object.keys(ART) as Look[];

const WIDTH = 88;
/** The artwork is 300 x 420; she sits on the line 72.8% of the way down and her legs hang below it. */
const HEIGHT = Math.round((WIDTH * 420) / 300);
const SEAT = Math.round(HEIGHT * 0.728);
const SULK_MS = 1600;
/** The kick while she dangles, and how long each frame of it shows. */
const KICK: readonly Look[] = ['held1', 'held0', 'held2', 'held0'];
const KICK_MS = 120;
const HOME = { damping: 13, stiffness: 190 };

/**
 * Tiny Bled sitting on the mini player with her legs over the edge (Bled backdrop only): eyes closed with the
 * music, dozing while it is paused, cross if you poke her. Pick her up and she kicks; let go and she drops back
 * into her seat. Decoration, so screen readers skip her. Absent from the Library, whose chips she would cover.
 */
export function Mascot({ playing }: { playing: boolean }) {
  const colors = useColors();
  // The Library's section chips sit where her legs would hang, so she stays out of their way there.
  const onLibrary = usePathname() === '/library';
  const [angry, setAngry] = useState(false);
  const [held, setHeld] = useState(false);
  const [kick, setKick] = useState(0);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const swing = useSharedValue(0);
  const shake = useSharedValue(0);

  useEffect(() => {
    if (!angry) return;
    const t = setTimeout(() => setAngry(false), SULK_MS);
    return () => clearTimeout(t);
  }, [angry]);
  useEffect(() => {
    if (!held) return;
    const t = setInterval(() => setKick((k) => k + 1), KICK_MS);
    return () => clearInterval(t);
  }, [held]);

  const grab = () => {
    haptics.tap();
    setAngry(false);
    setHeld(true);
  };
  const poke = () => {
    haptics.tap();
    setAngry(true);
    const step = (v: number) => withTiming(v, { duration: 55 });
    shake.set(withSequence(step(-4), step(4), step(-3), step(3), step(0)));
  };

  const pan = usePanGesture({
    minDistance: 6,
    onActivate: () => {
      'worklet';
      scheduleOnRN(grab);
    },
    onUpdate: (e) => {
      'worklet';
      x.set(e.translationX);
      y.set(Math.min(8, e.translationY));
      // She hangs from where she is held, so the body trails behind the finger.
      swing.set(withSpring(Math.max(-28, Math.min(28, -e.velocityX / 45)), { damping: 8, stiffness: 120 }));
    },
    onFinalize: () => {
      'worklet';
      x.set(withSpring(0, HOME));
      y.set(withSpring(0, HOME));
      swing.set(withSpring(0, { damping: 6, stiffness: 140 }));
      scheduleOnRN(setHeld, false);
    },
  });
  const tap = useTapGesture({
    onDeactivate: () => {
      'worklet';
      scheduleOnRN(poke);
    },
  });
  const gesture = useCompetingGestures(pan, tap);

  const body = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() + shake.get() }, { translateY: y.get() }, { rotate: `${swing.get()}deg` }],
  }));
  // The shadow stays on the glass, and thins and shrinks as she is lifted away from it.
  const shadow = useAnimatedStyle(() => {
    const lift = Math.min(1, Math.max(0, -y.get()) / 140);
    return { opacity: 1 - lift * 0.75, transform: [{ translateX: x.get() }, { scale: 1 - lift * 0.45 }] };
  });

  if (colors.backdrop !== 'bled' || onLibrary) return null;
  const look: Look = held ? KICK[kick % KICK.length] : angry ? 'angry' : playing ? 'listen' : 'sleep';

  return (
    <View pointerEvents="box-none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden style={styles.seat}>
      <Animated.View pointerEvents="none" style={[styles.shadow, shadow]}>
        <Image source={SHADOW} style={styles.frame} contentFit="contain" />
        {/* Her legs only cast on the glass while they hang against it. */}
        <Image source={LEG_SHADOW} style={[styles.frame, { opacity: held ? 0 : 1 }]} contentFit="contain" />
      </Animated.View>
      <GestureDetector gesture={gesture}>
        <Animated.View style={[styles.body, body]}>
          {/* The pictures take no touches: a browser would start dragging the image itself. All frames stay mounted:
              swapping the source would blink while the next one decodes. */}
          <View pointerEvents="none" style={styles.art}>
            {LOOKS.map((name) => (
              <Image key={name} source={ART[name]} style={[styles.frame, { opacity: name === look ? 1 : 0 }]} contentFit="contain" />
            ))}
          </View>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  // Left of the play button, where a title rarely reaches, so her legs cover neither text nor controls.
  seat: { position: 'absolute', right: 96, top: -SEAT, width: WIDTH, height: HEIGHT, zIndex: 1 },
  shadow: { ...StyleSheet.absoluteFill, transformOrigin: '50% 73%' },
  art: { width: WIDTH, height: HEIGHT },
  // Turns around the top of her head, like something held by the scruff.
  // The faint background is for Android, where the gesture handler lets touches fall through a view without one.
  body: { width: WIDTH, height: HEIGHT, transformOrigin: '50% 25%', backgroundColor: 'rgba(0,0,0,0.004)' },
  frame: { ...StyleSheet.absoluteFill },
});
