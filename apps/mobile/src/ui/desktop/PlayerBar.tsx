import { usePathname } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View, type GestureResponderEvent } from 'react-native';
import { useStore } from 'zustand';

import {
  formatDuration,
  player,
  setVolume,
  toggleMute,
  usePlayButton,
  usePlayer,
  useProgress,
  volumeStore,
  type AppTrack,
  type RepeatMode,
} from '@/core';

import { Artwork } from '../components/Artwork';
import { BusyRing } from '../components/BusyRing';
import { Icon, type IconName } from '../components/Icon';
import { LikeButton } from '../components/LikeButton';
import { Text } from '../components/Text';
import { openTrackActions } from '../components/TrackActions';
import { seekPlayer } from '../seek';
import { openSleepTimer, sleepShortLabel, useSleepLeft } from '../components/player/SleepTimer';
import { nav } from '../nav';
import { PLAYER_BAR_HEIGHT } from '../layout';
import { makeStyles, space, useColors } from '../theme';
import { Slider } from './Slider';
import { togglePanel, useDesk, type PanelKind } from './store';
import { Tip } from './Tip';
import { closeNowPlaying, openNowPlaying } from './now-playing';
import { Pressable } from './web';
import { msg, t } from '@/i18n';

/** Persistent transport along the bottom of the wide layout. */
export function PlayerBar() {
  const styles = useStyles();
  const current = usePlayer((s) => s.current);
  return (
    <View style={styles.bar} accessibilityRole="toolbar" accessibilityLabel={t('Player')}>
      <View style={styles.left}>{current ? <NowPlayingInfo track={current} /> : <Idle />}</View>
      <View style={styles.center}>
        <Transport disabled={!current} />
        <Progress track={current} />
      </View>
      <View style={styles.right}>
        <SleepButton />
        <PanelButton panel="lyrics" icon="lyrics" label={t('Lyrics')} shortcut="Y" disabled={!current} />
        <PanelButton panel="queue" icon="queue-list" label={t('Queue')} shortcut="Q" />
        <Volume />
        <ExpandButton disabled={!current} />
      </View>
    </View>
  );
}

function Idle() {
  const colors = useColors();
  return (
    <Text variant="caption" color={colors.textTertiary} numberOfLines={1}>
      {t('Pick a song to start listening')}
    </Text>
  );
}

function NowPlayingInfo({ track }: { track: AppTrack }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <>
      <Tip label={t('Now playing view')}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('Open now playing view')}
          onPress={openNowPlaying}
          onContextMenu={(e: MouseEvent) => {
            e.preventDefault();
            openTrackActions(track, { anchor: { x: e.clientX, y: e.clientY } });
          }}
          style={({ hovered }) => [styles.art, hovered && styles.artHover]}>
          <Artwork uri={track.artworkUri} label={track.album || track.title} size={56} recyclingKey={track.key} priority="high" />
        </Pressable>
      </Tip>
      <View style={styles.meta}>
        <LinkText
          variant="bodyStrong"
          color={colors.text}
          onPress={track.album ? () => goTo(() => nav.album(track.albumId, track.origin)) : undefined}>
          {track.title}
        </LinkText>
        <LinkText variant="caption" color={colors.textSecondary} onPress={() => goTo(() => nav.artist(track.artistId, track.origin))}>
          {track.artist}
        </LinkText>
      </View>
      <LikeButton track={track} size={20} />
    </>
  );
}

function goTo(fn: () => void) {
  closeNowPlaying();
  fn();
}

/** Text that underlines on hover, for title / artist links. */
function LinkText({
  children,
  onPress,
  variant,
  color,
}: {
  children: string;
  onPress?: () => void;
  variant: 'bodyStrong' | 'caption';
  color: string;
}) {
  const styles = useStyles();
  return (
    <Pressable disabled={!onPress} onPress={onPress} accessibilityRole="link" style={styles.link}>
      {({ hovered }) => (
        <Text variant={variant} color={color} numberOfLines={1} style={hovered && onPress ? styles.underline : undefined}>
          {children}
        </Text>
      )}
    </Pressable>
  );
}

const REPEAT: Record<RepeatMode, { label: string; one?: boolean }> = {
  off: { label: msg('Repeat off') },
  all: { label: msg('Repeat all') },
  one: { label: msg('Repeat one'), one: true },
};

function Transport({ disabled }: { disabled: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  const { mode, label } = usePlayButton();
  const shuffle = usePlayer((s) => s.shuffle);
  const repeat = usePlayer((s) => s.repeat);
  return (
    <View style={styles.transport}>
      <BarButton
        icon="shuffle"
        label={shuffle ? t('Shuffle on') : t('Shuffle off')}
        shortcut="S"
        active={shuffle}
        disabled={disabled}
        onPress={player.toggleShuffle}
      />
      <BarButton icon="play-skip-back" label={t('Previous')} shortcut="Shift ←" size={20} disabled={disabled} onPress={player.previous} />
      <Tip label={mode === 'play' ? t('Play') : t('Pause')} shortcut="Space">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ busy: mode === 'busy', disabled: !!disabled }}
          // react-native-web drops accessibilityState.busy.
          aria-busy={mode === 'busy' || undefined}
          disabled={disabled}
          onPress={player.togglePlay}
          style={({ hovered, pressed }) => [
            styles.play,
            hovered && styles.playHover,
            pressed && styles.playPressed,
            disabled && styles.dim,
          ]}>
          {mode === 'busy' && <BusyRing size={32} stroke={2.5} color={colors.onAccent} />}
          <Icon name={mode === 'play' ? 'play' : 'pause'} size={20} color={colors.onAccent} />
        </Pressable>
      </Tip>
      <BarButton icon="play-skip-forward" label={t('Next')} shortcut="Shift →" size={20} disabled={disabled} onPress={player.next} />
      <View>
        <BarButton
          icon="repeat"
          label={t(REPEAT[repeat].label)}
          shortcut="R"
          active={repeat !== 'off'}
          disabled={disabled}
          onPress={player.cycleRepeat}
        />
        {REPEAT[repeat].one ? (
          <View pointerEvents="none" style={styles.badge}>
            <Text style={styles.badgeText}>1</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

function Progress({ track }: { track: AppTrack | null }) {
  const styles = useStyles();
  const { positionMs, durationMs: live } = useProgress();
  const [scrub, setScrub] = useState<number | null>(null);
  const durationMs = live > 0 ? live : (track?.durationMs ?? 0);
  const value = durationMs > 0 ? positionMs / durationMs : 0;
  const shownMs = scrub !== null ? scrub * durationMs : track ? positionMs : 0;
  return (
    <View style={styles.progress}>
      <Text variant="mono" style={[styles.time, styles.timeLeft]}>
        {formatDuration(shownMs)}
      </Text>
      <View style={styles.flex}>
        <Slider
          label={t('Seek')}
          value={value}
          valueText={t('{position} of {duration}', { position: formatDuration(shownMs), duration: formatDuration(durationMs) })}
          step={durationMs > 0 ? 5000 / durationMs : 0.05}
          disabled={!track || durationMs <= 0}
          onScrub={setScrub}
          onCommit={(v) => {
            setScrub(null);
            seekPlayer(Math.round(v * durationMs));
          }}
        />
      </View>
      <Text variant="mono" style={styles.time}>
        {formatDuration(durationMs)}
      </Text>
    </View>
  );
}

function Volume() {
  const styles = useStyles();
  const volume = useStore(volumeStore, (s) => s.volume);
  const muted = useStore(volumeStore, (s) => s.muted);
  const silent = muted || volume === 0;
  return (
    <View style={styles.volume}>
      <BarButton
        icon={silent ? 'volume-mute' : volume < 0.5 ? 'volume-low' : 'volume-high'}
        label={silent ? t('Unmute') : t('Mute')}
        shortcut="M"
        onPress={toggleMute}
      />
      <View style={styles.volumeSlider}>
        <Slider
          label={t('Volume')}
          value={muted ? 0 : volume}
          valueText={`${Math.round((muted ? 0 : volume) * 100)}%`}
          onScrub={setVolume}
          onCommit={setVolume}
        />
      </View>
    </View>
  );
}

function PanelButton({
  panel,
  icon,
  label,
  shortcut,
  disabled,
}: {
  panel: PanelKind;
  icon: IconName;
  label: string;
  shortcut: string;
  disabled?: boolean;
}) {
  const open = useDesk((s) => s.panel === panel);
  return (
    <BarButton icon={icon} label={label} shortcut={shortcut} active={open} dot={open} disabled={disabled} onPress={() => togglePanel(panel)} />
  );
}

/** Moon, with the time left beside it while a timer runs; opens the timer menu at the click. */
function SleepButton() {
  const styles = useStyles();
  const colors = useColors();
  const { timer, leftMs } = useSleepLeft();
  const short = timer ? sleepShortLabel(timer, leftMs) : null;
  return (
    <View style={styles.sleep}>
      <BarButton
        icon={timer ? 'moon' : 'moon-outline'}
        label={timer ? (timer.kind === 'endOfSong' ? t('Sleep timer: stops when this song ends') : t('Sleep timer: {time} left', { time: short ?? '' })) : t('Sleep timer')}
        active={!!timer}
        size={17}
        onPress={(e) => {
          // Click point, so the menu opens over the bar (upward) instead of as a centered dialog.
          const ne = e?.nativeEvent as { pageX?: number; pageY?: number } | undefined;
          openSleepTimer(ne?.pageX !== undefined && ne.pageY !== undefined ? { anchor: { x: ne.pageX, y: ne.pageY } } : {});
        }}
      />
      {short ? (
        <Text variant="mono" color={colors.accentText} style={styles.sleepText} numberOfLines={1}>
          {short}
        </Text>
      ) : null}
    </View>
  );
}

function ExpandButton({ disabled }: { disabled: boolean }) {
  const open = usePathname() === '/player';
  return (
    <BarButton
      icon={open ? 'contract-outline' : 'expand-outline'}
      label={open ? t('Close now playing') : t('Now playing view')}
      shortcut="F"
      size={18}
      disabled={disabled && !open}
      onPress={open ? closeNowPlaying : openNowPlaying}
    />
  );
}

export function BarButton({
  icon,
  label,
  shortcut,
  onPress,
  active,
  dot,
  disabled,
  size = 18,
}: {
  icon: IconName;
  label: string;
  shortcut?: string;
  onPress: (e?: GestureResponderEvent) => void;
  active?: boolean;
  dot?: boolean;
  disabled?: boolean;
  size?: number;
}) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Tip label={label} shortcut={shortcut}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: active, disabled }}
        disabled={disabled}
        onPress={onPress}
        style={({ hovered, pressed }) => [styles.btn, hovered && styles.btnHover, pressed && styles.btnPressed, disabled && styles.dim]}>
        {({ hovered }) => (
          <>
            <Icon name={icon} size={size} color={active ? colors.accentText : hovered ? colors.text : colors.textSecondary} />
            {dot ? <View style={styles.dot} /> : null}
          </>
        )}
      </Pressable>
    </Tip>
  );
}

const useStyles = makeStyles((colors) => ({
  bar: {
    height: PLAYER_BAR_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.lg,
    gap: space.lg,
    backgroundColor: colors.bg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  left: { flex: 1, flexBasis: 0, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.md },
  center: { flex: 1.4, flexBasis: 0, maxWidth: 680, alignItems: 'center', gap: 2 },
  right: { flex: 1, flexBasis: 0, minWidth: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 2 },
  art: { borderRadius: 8, transitionProperty: 'transform', transitionDuration: '160ms' } as object,
  artHover: { transform: [{ scale: 1.04 }] },
  meta: { flexShrink: 1, minWidth: 0, gap: 1 },
  link: { alignSelf: 'flex-start', maxWidth: '100%' },
  underline: { textDecorationLine: 'underline' },
  transport: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  play: {
    width: 36,
    height: 36,
    borderRadius: 18,
    marginHorizontal: space.xs,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
    transitionProperty: 'transform, background-color',
    transitionDuration: '140ms',
  } as object,
  playHover: { transform: [{ scale: 1.06 }] },
  playPressed: { transform: [{ scale: 0.94 }], backgroundColor: colors.accentPressed },
  progress: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: space.sm },
  flex: { flex: 1 },
  time: { width: 40, fontSize: 11, color: colors.textTertiary },
  timeLeft: { textAlign: 'right' },
  sleep: { flexDirection: 'row', alignItems: 'center', marginRight: space.xs },
  sleepText: { fontSize: 11, marginLeft: -2 },
  volume: { flexDirection: 'row', alignItems: 'center', gap: 2, marginLeft: space.xs },
  volumeSlider: { width: 96, marginRight: space.sm },
  btn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  btnHover: { backgroundColor: colors.pressed },
  btnPressed: { transform: [{ scale: 0.92 }] },
  dim: { opacity: 0.35 },
  dot: { position: 'absolute', bottom: 2, width: 4, height: 4, borderRadius: 2, backgroundColor: colors.accent },
  badge: {
    position: 'absolute',
    top: 3,
    right: 3,
    minWidth: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: colors.onAccent, fontSize: 8, lineHeight: 10, fontWeight: '800' },
}));
