/** Pieces the player's styles share. */
import { useIsFocused } from 'expo-router';
import { useEffect } from 'react';
import { Pressable } from 'react-native';
import {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { onProgress, useActiveLyric, useLite, useServerTrack, type AppTrack, type LyricLine, type Lyrics } from '@/core';

import { spokenLabel } from '../../a11y';
import { nav } from '../../nav';
import { usePlayingQuality } from '../../playing-quality';
import { makeStyles, space, useColors } from '../../theme';
import { Icon } from '../Icon';
import { Text } from '../Text';
import { qualityLabel } from './quality-label-pure';
import { t } from '@/i18n';

/** "FLAC · Lossless", "MP3 · 320 kbps", or "Converted · Opus 128 kbps" when the server makes it smaller. */
export function QualityLabel({ track }: { track: AppTrack }) {
  const styles = useStyles();
  // Stored copies (likes, queue) may predate the server's stream details.
  const { track: fresh } = useServerTrack(track.origin === 'remote' ? track.id : '');
  const { q } = usePlayingQuality(fresh ?? track);
  return (
    <Text variant="micro" numberOfLines={1} style={styles.quality}>
      {qualityLabel(q)}
    </Text>
  );
}

/**
 * The slot under the transport, the same height for every song so nothing above it moves. With `line`, a synced song
 * shows the line being sung (tap opens the lyrics); otherwise it is the hint that scrolls down to them.
 */
export function LyricSlot({ lyrics, has, line, onScroll }: { lyrics: Lyrics | null; has: boolean; line: boolean; onScroll: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  const synced = line && lyrics?.synced?.length ? lyrics.synced : null;
  return (
    <Pressable
      onPress={synced ? () => nav.lyrics() : onScroll}
      disabled={!has}
      hitSlop={8}
      style={[styles.slot, line && styles.slotLine, !has && styles.hidden]}
      pointerEvents={has ? 'auto' : 'none'}
      accessibilityElementsHidden={!has}
      importantForAccessibility={has ? 'auto' : 'no-hide-descendants'}
      aria-hidden={!has}
      accessibilityRole="button"
      accessibilityLabel={synced ? spokenLabel(t('Current line, open lyrics')) : t('Scroll to lyrics')}>
      {synced ? (
        <>
          <CurrentLine lines={synced} />
          <Icon name="chevron-forward" size={14} color={colors.textSecondary} />
        </>
      ) : (
        <>
          <Text variant="micro" color={colors.textSecondary} style={styles.hint}>
            {t('LYRICS')}
          </Text>
          <Icon name="chevron-down" size={14} color={colors.textSecondary} />
        </>
      )}
    </Pressable>
  );
}

function CurrentLine({ lines }: { lines: LyricLine[] }) {
  const styles = useStyles();
  const active = useActiveLyric(lines);
  return (
    <Text variant="bodyStrong" numberOfLines={1} style={styles.line}>
      {/* The intro and instrumental breaks have no words. */}
      {lines[active]?.text || '♪'}
    </Text>
  );
}

/** How far the song is, 0 to 1, on the UI thread. It only changes with playback ticks: still while paused. */
export function useProgressRatio(): SharedValue<number> {
  const ratio = useSharedValue(0);
  useEffect(
    () => onProgress((p) => ratio.set(p.durationMs > 0 ? Math.min(1, Math.max(0, p.positionMs / p.durationMs)) : 0)),
    [ratio],
  );
  return ratio;
}

/**
 * An endless turn, one revolution in `periodMs`, only while the music plays and the screen is on top; never under
 * Fewer effects or reduced motion. It stops where it is and goes on from there.
 */
export function useSpin(playing: boolean, periodMs: number) {
  const lite = useLite();
  const reduced = useReducedMotion();
  const focused = useIsFocused();
  const spinning = playing && focused && !lite && !reduced;
  const angle = useSharedValue(0);
  useEffect(() => {
    if (!spinning) return;
    const from = angle.get() % 360;
    angle.set(from);
    angle.set(withRepeat(withTiming(from + 360, { duration: periodMs, easing: Easing.linear }), -1, false));
    return () => cancelAnimation(angle);
  }, [spinning, periodMs, angle]);
  return useAnimatedStyle(() => ({ transform: [{ rotate: `${angle.get()}deg` }] }));
}

const useStyles = makeStyles((colors) => ({
  quality: { color: colors.textSecondary, flexShrink: 1 },
  slot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    // The hint's own height, as Classic has it; a sung line needs a little more.
    height: 18,
    alignSelf: 'center',
    maxWidth: '100%',
  },
  slotLine: { height: 22 },
  hidden: { opacity: 0 },
  hint: { letterSpacing: 1, fontWeight: '700' },
  line: { flexShrink: 1 },
}));
