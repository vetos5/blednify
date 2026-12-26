import { useEffect, useState } from 'react';
import { View } from 'react-native';

import {
  formatSleepLeft,
  player,
  SLEEP_EXTEND_MIN,
  SLEEP_PRESETS_MIN,
  sleepRemainingMs,
  useSleepTimer,
  type SleepTimer,
} from '@/core';
import { haptics } from '@/ui/haptics';
import { showSheet, type SheetAnchor } from '@/ui/overlay';
import { makeStyles, radius, space, useColors } from '@/ui/theme';

import { SheetAction, SheetHeader } from '../ActionSheet';
import { Icon } from '../Icon';
import { IconButton } from '../IconButton';
import { PressableScale } from '../PressableScale';
import { Text } from '../Text';
import { t, tn } from '@/i18n';

/**
 * The armed timer and its time left, re-rendered every second while a timed one runs. Display only: the engine
 * stops playback from status events (see engine.ts, "Sleep timer"), not from this interval.
 */
export function useSleepLeft(): { timer: SleepTimer | null; leftMs: number | null } {
  const timer = useSleepTimer();
  const [now, setNow] = useState(() => Date.now());
  const timed = timer?.kind === 'time';
  useEffect(() => {
    if (!timed) return;
    // Right away too: `now` is stale from before the timer was armed or extended.
    const first = setTimeout(() => setNow(Date.now()), 0);
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [timed, timer]);
  return { timer, leftMs: timer ? sleepRemainingMs(timer, now) : null };
}

/** Short label for a running timer: time left, or "Song end". */
export function sleepShortLabel(timer: SleepTimer, leftMs: number | null): string {
  return timer.kind === 'endOfSong' ? t('Song end') : formatSleepLeft(leftMs ?? 0);
}

export function openSleepTimer(opts: { anchor?: SheetAnchor } = {}) {
  showSheet(<SleepTimerSheet />, opts);
}

const minutesLabel = (m: number) => (m === 60 ? t('1 hour') : tn('{count} minute', '{count} minutes', m));

function SleepTimerSheet() {
  const { timer, leftMs } = useSleepLeft();
  const colors = useColors();
  const subtitle = !timer
    ? t('Pause playback after')
    : timer.kind === 'endOfSong'
      ? t('Stops when this song ends')
      : t('Stops in {time}', { time: formatSleepLeft(leftMs ?? 0) });
  return (
    <View>
      <SheetHeader title={t('Sleep timer')} subtitle={subtitle} />
      {timer?.kind === 'time'
        ? SLEEP_EXTEND_MIN.map((m) => (
            // Kept open so the new time left shows right away.
            <SheetAction key={`+${m}`} icon="add" label={tn('Add {count} minute', 'Add {count} minutes', m)} keepOpen onPress={() => player.extendSleep(m)} />
          ))
        : null}
      {timer?.kind !== 'time'
        ? SLEEP_PRESETS_MIN.map((m) => (
            <SheetAction key={m} icon="time-outline" label={minutesLabel(m)} onPress={() => player.sleepIn(m)} />
          ))
        : null}
      {timer?.kind !== 'endOfSong' ? (
        <SheetAction icon="musical-note" label={t('End of this song')} onPress={player.sleepAtEndOfSong} />
      ) : null}
      {timer ? (
        <SheetAction icon="timer-off-outline" label={t('Turn off')} iconColor={colors.accentText} onPress={player.cancelSleep} />
      ) : null}
    </View>
  );
}

/** Moon on the phone player: an icon while off, the time left (accent) while a timer runs. */
export function SleepTimerButton() {
  const styles = useStyles();
  const colors = useColors();
  const { timer, leftMs } = useSleepLeft();
  if (!timer) return <IconButton icon="moon-outline" label={t('Sleep timer')} size={24} onPress={() => openSleepTimer()} />;
  const short = sleepShortLabel(timer, leftMs);
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={timer.kind === 'endOfSong' ? t('Sleep timer: stops when this song ends') : t('Sleep timer: {time} left', { time: short })}
      activeScale={0.92}
      onPress={() => {
        haptics.tap();
        openSleepTimer();
      }}
      style={styles.pill}>
      <Icon name="moon" size={18} color={colors.accentText} />
      <Text variant="mono" color={colors.accentText} style={styles.pillText}>
        {short}
      </Text>
    </PressableScale>
  );
}

const useStyles = makeStyles((colors) => ({
  pill: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingHorizontal: space.md,
    marginHorizontal: space.xxs,
    borderRadius: radius.pill,
    backgroundColor: colors.pressed,
  },
  pillText: { fontSize: 13 },
}));
