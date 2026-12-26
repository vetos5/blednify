/** A record with the cover as its label. The label turns; the tonearm moves inwards as the song plays. */
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import { useLite, type AppTrack } from '@/core';

import { blend, makeStyles, useColors, withAlpha } from '../../theme';
import { Artwork } from '../Artwork';
import { useProgressRatio, useSpin } from './parts';

/** Where the needle is, from the record's centre in radii: the first groove and the last. */
const OUTER = 0.92;
const INNER = 0.52;
/** The arm's pivot from the record's centre, and its length, in radii. */
const PIVOT_X = 0.9;
const PIVOT_Y = -0.86;
const ARM = 1.25;
const GROOVES = [0.94, 0.86, 0.79, 0.7, 0.63, 0.56];

export function VinylArt({ track, width, height, playing }: { track: AppTrack; width: number; height: number; playing: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  const size = Math.floor(Math.max(0, Math.min(width - 8, height - 4)));
  const r = size / 2;
  const cx = width / 2 - r * 0.03;
  const cy = height / 2;
  const label = Math.round(size * 0.46);
  const spin = useSpin(playing, 5400);
  const lite = useLite();
  const ratio = useProgressRatio();
  const length = r * ARM;
  const armStyle = useAnimatedStyle(() => {
    // The angle that puts the needle `need` radii from the centre (law of cosines in pivot, centre, needle).
    const need = OUTER - (OUTER - INNER) * ratio.get();
    const d = Math.hypot(PIVOT_X, PIVOT_Y);
    const off = Math.acos(Math.min(1, Math.max(-1, (ARM * ARM + d * d - need * need) / (2 * ARM * d))));
    const toCentre = Math.atan2(-PIVOT_Y, -PIVOT_X);
    return { transform: [{ rotate: `${((toCentre - off) * 180) / Math.PI - 90}deg` }] };
  });
  if (size < 80) return null;

  return (
    <View style={{ width, height }} pointerEvents="none">
      <View style={[styles.disc, lite && styles.flat, { left: cx - r, top: cy - r, width: size, height: size, borderRadius: r }]}>
        {GROOVES.map((g) => (
          <View key={g} style={[styles.groove, { left: r * (1 - g) - 1, top: r * (1 - g) - 1, width: size * g, height: size * g, borderRadius: r * g }]} />
        ))}
        {/* The light on the grooves stays put while the record turns. */}
        <LinearGradient
          colors={[withAlpha(colors.white, 0), withAlpha(colors.white, 0.11), withAlpha(colors.white, 0), withAlpha(colors.white, 0), withAlpha(colors.white, 0.08), withAlpha(colors.white, 0)]}
          locations={[0.12, 0.26, 0.4, 0.6, 0.76, 0.9]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[StyleSheet.absoluteFill, { borderRadius: r }]}
        />
        <Animated.View style={[{ width: label, height: label, borderRadius: label / 2 }, spin]}>
          <Artwork uri={track.artworkUri} label={track.album || track.title} size={label} radius={label / 2} recyclingKey={track.key} priority="high" />
        </Animated.View>
        <View style={styles.spindle} />
      </View>
      <Animated.View style={[styles.arm, { left: cx + r * PIVOT_X - 12, top: cy + r * PIVOT_Y, height: length }, armStyle]}>
        <View style={styles.weight} />
        <View style={[styles.tube, { height: length - 18 }]} />
        <View style={[styles.head, { top: length - 26 }]} />
      </Animated.View>
      <View style={[styles.pivot, { left: cx + r * PIVOT_X - 14, top: cy + r * PIVOT_Y - 14, backgroundColor: blend(colors.black, colors.white, 0.3) }]}>
        <View style={styles.pivotCap} />
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  disc: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: blend(colors.black, colors.white, 0.04),
    borderWidth: 1,
    borderColor: withAlpha(colors.white, 0.16),
    shadowColor: colors.black,
    shadowOpacity: 0.55,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 14 },
    elevation: 16,
  },
  flat: { elevation: 0, shadowOpacity: 0 },
  groove: { position: 'absolute', borderWidth: 1, borderColor: withAlpha(colors.white, 0.07) },
  spindle: {
    position: 'absolute',
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: blend(colors.white, colors.black, 0.25),
    borderWidth: 2,
    borderColor: colors.black,
  },
  arm: { position: 'absolute', width: 24, alignItems: 'center', transformOrigin: 'top', elevation: 20 },
  weight: { position: 'absolute', top: -30, width: 16, height: 20, borderRadius: 4, backgroundColor: blend(colors.white, colors.black, 0.4) },
  tube: {
    width: 5,
    marginTop: -10,
    borderRadius: 3,
    backgroundColor: blend(colors.white, colors.black, 0.18),
    shadowColor: colors.black,
    shadowOpacity: 0.5,
    shadowRadius: 4,
    shadowOffset: { width: 3, height: 4 },
  },
  head: {
    position: 'absolute',
    width: 16,
    height: 28,
    borderRadius: 4,
    backgroundColor: blend(colors.black, colors.white, 0.22),
    borderWidth: 1,
    borderColor: withAlpha(colors.white, 0.4),
  },
  pivot: {
    position: 'absolute',
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 21,
  },
  pivotCap: { width: 12, height: 12, borderRadius: 6, backgroundColor: blend(colors.white, colors.black, 0.15) },
}));
