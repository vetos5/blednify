/** A compact cassette with the cover as its label: the reels turn, and the tape winds across as the song plays. */
import { useState } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';

import { useLite, type AppTrack } from '@/core';

import { blend, makeStyles, useColors, withAlpha } from '../../theme';
import { Artwork } from '../Artwork';
import { Text } from '../Text';
import { useProgressRatio, useSpin } from './parts';

const ASPECT = 1.56;
const TEETH = [0, 60, 120];

function CassetteLabel({ track, size }: { track: AppTrack; size: number }) {
  const [ready, setReady] = useState(false);
  return (
    <Artwork
      uri={track.artworkUri}
      label={track.album || track.title}
      size={size}
      radius={0}
      priority="high"
      onCoverReady={ready ? undefined : () => setReady(true)}
    />
  );
}

export function CassetteArt({ track, width, height, playing }: { track: AppTrack; width: number; height: number; playing: boolean }) {
  const styles = useStyles();
  const w = Math.floor(Math.max(0, Math.min(width, (height - 4) * ASPECT)));
  const h = Math.floor(w / ASPECT);
  const ratio = useProgressRatio();
  const lite = useLite();
  if (w < 160) return null;

  const labelW = w - 24;
  const labelH = Math.round(h * 0.68);
  const strip = Math.round(labelH * 0.2);
  const winW = Math.round(w * 0.68);
  const winH = Math.round(h * 0.29);
  const hub = Math.round(winH * 0.58);
  const full = winH * 0.82;

  return (
    <View style={{ width, height, alignItems: 'center', justifyContent: 'center' }} pointerEvents="none">
      <View style={[styles.shell, lite && styles.flat, { width: w, height: h }]}>
        <View style={[styles.label, { width: labelW, height: labelH }]}>
          <View style={{ height: labelH - strip, overflow: 'hidden', justifyContent: 'center' }}>
            <CassetteLabel key={track.artworkUri} track={track} size={labelW} />
          </View>
          <View style={[styles.strip, { height: strip }]}>
            <Text style={styles.side}>A</Text>
            <Text style={styles.written} numberOfLines={1}>
              {track.album || track.title}
            </Text>
          </View>
        </View>
        <View style={[styles.window, { width: winW, height: winH, borderRadius: winH / 2, top: Math.round(h * 0.27), left: (w - winW) / 2 - 1 }]}>
          <Reel at={winH / 2} winH={winH} hub={hub} full={full} ratio={ratio} supply playing={playing} />
          <Reel at={winW - winH / 2 - 2} winH={winH} hub={hub} full={full} ratio={ratio} playing={playing} />
        </View>
        {/* The head opening along the bottom edge. */}
        <View style={[styles.foot, { width: w * 0.6, height: h - labelH - 20 }]}>
          <View style={styles.hole} />
          <View style={styles.slot} />
          <View style={styles.hole} />
        </View>
        <View style={[styles.screw, styles.tl]} />
        <View style={[styles.screw, styles.tr]} />
        <View style={[styles.screw, styles.bl]} />
        <View style={[styles.screw, styles.br]} />
      </View>
    </View>
  );
}

/** One reel: its wound tape (scaled, not resized) and the toothed hub that turns. */
function Reel({
  at,
  winH,
  hub,
  full,
  ratio,
  supply,
  playing,
}: {
  at: number;
  winH: number;
  hub: number;
  full: number;
  ratio: SharedValue<number>;
  supply?: boolean;
  playing: boolean;
}) {
  const styles = useStyles();
  const colors = useColors();
  const spin = useSpin(playing, 3200);
  const bare = hub / 2 + 2;
  const pack = useAnimatedStyle(() => {
    const wound = supply ? 1 - ratio.get() : ratio.get();
    // Tape of one thickness: its area, not its radius, follows the time.
    return { transform: [{ scale: Math.sqrt(bare * bare + (full * full - bare * bare) * wound) / full }] };
  });
  return (
    <>
      <Animated.View
        style={[styles.pack, { left: at - full, top: winH / 2 - full - 1, width: full * 2, height: full * 2, borderRadius: full }, pack]}
      />
      <Animated.View style={[styles.hub, { left: at - hub / 2, top: (winH - hub) / 2 - 1, width: hub, height: hub, borderRadius: hub / 2 }, spin]}>
        {TEETH.map((deg) => (
          <View key={deg} style={[styles.tooth, { height: hub - 4, backgroundColor: blend(colors.black, colors.white, 0.1), transform: [{ rotate: `${deg}deg` }] }]} />
        ))}
        <View style={[styles.axle, { width: hub * 0.5, height: hub * 0.5, borderRadius: hub * 0.25 }]} />
      </Animated.View>
    </>
  );
}

const useStyles = makeStyles((colors) => ({
  shell: {
    borderRadius: 16,
    alignItems: 'center',
    paddingTop: 11,
    backgroundColor: blend(colors.bg, colors.white, 0.14),
    borderWidth: 1,
    borderColor: withAlpha(colors.white, 0.22),
    shadowColor: colors.black,
    shadowOpacity: 0.55,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 14 },
    elevation: 16,
  },
  flat: { elevation: 0, shadowOpacity: 0 },
  label: { borderRadius: 8, overflow: 'hidden', backgroundColor: colors.white },
  strip: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, backgroundColor: blend(colors.white, colors.warning, 0.08) },
  side: { fontSize: 15, lineHeight: 18, fontWeight: '900', color: colors.black },
  written: { flex: 1, fontSize: 12, lineHeight: 16, fontWeight: '600', color: colors.black },
  window: {
    position: 'absolute',
    overflow: 'hidden',
    backgroundColor: blend(colors.black, colors.white, 0.06),
    borderWidth: 1,
    borderColor: withAlpha(colors.white, 0.45),
  },
  pack: { position: 'absolute', backgroundColor: blend(colors.black, colors.warning, 0.26), borderWidth: 1, borderColor: withAlpha(colors.warning, 0.35) },
  hub: { position: 'absolute', alignItems: 'center', justifyContent: 'center', backgroundColor: blend(colors.white, colors.black, 0.08) },
  tooth: { position: 'absolute', width: 4, borderRadius: 1 },
  axle: { backgroundColor: blend(colors.black, colors.white, 0.1) },
  foot: {
    position: 'absolute',
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
    borderTopLeftRadius: 10,
    borderTopRightRadius: 10,
    backgroundColor: withAlpha(colors.black, 0.28),
  },
  hole: { width: 11, height: 11, borderRadius: 6, backgroundColor: blend(colors.black, colors.white, 0.04) },
  slot: { width: '34%', height: 9, borderRadius: 2, backgroundColor: blend(colors.black, colors.warning, 0.26) },
  screw: { position: 'absolute', width: 6, height: 6, borderRadius: 3, backgroundColor: withAlpha(colors.white, 0.4) },
  tl: { top: 4, left: 4 },
  tr: { top: 4, right: 4 },
  bl: { bottom: 5, left: 5 },
  br: { bottom: 5, right: 5 },
}));
