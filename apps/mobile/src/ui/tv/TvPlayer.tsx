/**
 * The TV's Now Playing: the cover and the remote's controls on the left, the words on the right. Left alone while
 * music plays, the controls fade; then the picture dims and drifts a little, so nothing burns into the panel.
 */
import { useIsFocused } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  hasLyrics,
  player,
  useLyrics,
  usePlayButton,
  usePlayer,
  usePrefetchLyrics,
  type AppTrack,
  type Lyrics,
  type RepeatMode,
} from '@/core';
import { useLyricsPrefs } from '@/core/lyrics-prefs';
import { Artwork } from '@/ui/components/Artwork';
import { BusyRing } from '@/ui/components/BusyRing';
import { EmptyState } from '@/ui/components/EmptyState';
import { Icon } from '@/ui/components/Icon';
import { IconButton } from '@/ui/components/IconButton';
import { LikeButton } from '@/ui/components/LikeButton';
import { lyricSize, SyncedLyrics } from '@/ui/components/lyrics/SyncedLyrics';
import { useKeepScreenOn } from '@/ui/components/lyrics/useKeepScreenOn';
import { openPlayerMenu } from '@/ui/components/player/player-menu';
import { RoomIndicator } from '@/ui/components/player/RoomsSheet';
import { SleepTimerButton } from '@/ui/components/player/SleepTimer';
import { PlaylistPicker } from '@/ui/components/PlaylistPicker';
import { PressableScale } from '@/ui/components/PressableScale';
import { PrimaryButton } from '@/ui/components/PrimaryButton';
import { SeekBar } from '@/ui/components/SeekBar';
import { Text } from '@/ui/components/Text';
import { goBack, nav } from '@/ui/nav';
import { showSheet, useOverlay } from '@/ui/overlay';
import { makeStyles, radius, space, useColors } from '@/ui/theme';

import { TvFocusScope, TV_FIRST } from './FocusScope';
import { useTvCapture, useTvKeys } from './tv';
import { DRIFT_EVERY_MS, driftAt, playerCaptures, playerIdle, type PlayerIdle } from './tv-pure';

const COVER = 200;
const UP_NEXT = 6;

/** `active` again on any key, and whenever something (a sheet, another screen) is over the player. */
function useIdle(playing: boolean, watching: boolean): PlayerIdle {
  const [idle, setIdle] = useState<PlayerIdle>('active');
  const touched = useRef(0);
  useTvKeys((key) => {
    if (key !== 'any') return;
    touched.current = Date.now();
    setIdle('active');
  });
  useEffect(() => {
    if (!watching) return;
    touched.current = Date.now();
    const id = setInterval(() => setIdle(playerIdle(Date.now() - touched.current, playing)), 500);
    return () => {
      clearInterval(id);
      setIdle('active');
    };
  }, [playing, watching]);
  return watching ? idle : 'active';
}

/** A slow walk of a few points while nobody is at the remote. */
function useDrift(on: boolean): { x: number; y: number } {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!on) return;
    const id = setInterval(() => setStep((s) => s + 1), DRIFT_EVERY_MS);
    return () => clearInterval(id);
  }, [on]);
  return driftAt(on ? step : 0);
}

export function TvPlayer({ backdrop }: { backdrop: ReactNode }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const current = usePlayer((s) => s.current);
  const playing = usePlayer((s) => s.isPlaying);
  const { lyrics } = useLyrics(current);
  usePrefetchLyrics(usePlayer((s) => s.queue[s.index + 1]));
  const focused = useIsFocused();
  const sheetOpen = useOverlay((s) => s.sheet !== null);
  const watching = focused && !sheetOpen && current !== null;

  const idle = useIdle(playing, watching);
  const hidden = playing && idle !== 'active';
  const drift = useDrift(idle !== 'active');
  useTvCapture(watching ? playerCaptures(playing || idle === 'dimmed' ? idle : 'active') : []);
  useTvKeys((key) => {
    if (key === 'menu' && watching && idle === 'active') openPlayerMenu(current);
  });

  const words = hasLyrics(lyrics) ? lyrics : null;
  const keepAwake = useLyricsPrefs((p) => p.keepAwake);
  // With nothing to read, the TV's own screensaver may as well take over.
  useKeepScreenOn(keepAwake && playing && words !== null);

  const fade = useSharedValue(1);
  const dim = useSharedValue(0);
  useEffect(() => {
    fade.set(withTiming(hidden ? 0 : 1, { duration: hidden ? 600 : 150 }));
    dim.set(withTiming(idle === 'dimmed' ? 0.5 : 0, { duration: idle === 'dimmed' ? 2000 : 150 }));
  }, [hidden, idle, fade, dim]);
  const controls = useAnimatedStyle(() => ({ opacity: fade.get() }));
  const dimming = useAnimatedStyle(() => ({ opacity: dim.get() }));

  if (!current) {
    return (
      <View style={[styles.root, styles.center]}>
        {backdrop}
        <EmptyState icon="musical-notes-outline" title="Nothing playing" message="Pick something from your library to start listening.">
          <PrimaryButton label="Back" icon="chevron-back" variant="surface" onPress={goBack} />
        </EmptyState>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      {backdrop}
      <View
        style={[
          styles.columns,
          { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right },
        ]}>
        <View style={[styles.song, { transform: [{ translateX: drift.x }, { translateY: drift.y }] }]}>
          <Artwork
            uri={current.artworkUri}
            label={current.album || current.title}
            size={COVER}
            radius={radius.lg}
            recyclingKey={current.key}
            priority="high"
          />
          <View style={styles.names}>
            <RoomIndicator />
            <Text variant="title" numberOfLines={1} style={styles.centerText}>
              {current.title}
            </Text>
            <Text variant="body" color="rgba(255,255,255,0.75)" numberOfLines={1} style={styles.centerText}>
              {current.album ? `${current.artist} · ${current.album}` : current.artist}
            </Text>
          </View>
          <Animated.View style={[styles.controls, controls]}>
            <SeekBar key={current.key} fallbackDurationMs={current.durationMs} />
            <Transport hidden={hidden} track={current} />
            <Actions track={current} />
          </Animated.View>
        </View>
        {/* Read, not operated: the remote stays with the controls. The Lyrics button opens the whole page. */}
        <TvFocusScope active={false} style={styles.words}>
          {words ? <Words track={current} lyrics={words} /> : <UpNext />}
        </TvFocusScope>
      </View>
      <Animated.View style={[styles.dim, dimming]} pointerEvents="none" />
    </View>
  );
}

const REPEAT_LABEL: Record<RepeatMode, string> = { off: 'Repeat off', all: 'Repeat all', one: 'Repeat one' };

function Transport({ hidden, track }: { hidden: boolean; track: AppTrack }) {
  const styles = useStyles();
  const colors = useColors();
  const { mode, label } = usePlayButton();
  const shuffle = usePlayer((s) => s.shuffle);
  const repeat = usePlayer((s) => s.repeat);
  return (
    <View style={styles.row}>
      <IconButton
        icon="shuffle"
        label={shuffle ? 'Shuffle on' : 'Shuffle off'}
        color={shuffle ? colors.accentText : colors.textSecondary}
        onPress={player.toggleShuffle}
      />
      <IconButton icon="play-skip-back" label="Previous" size={28} diameter={52} onPress={player.previous} />
      <PressableScale
        nativeID={TV_FIRST}
        // Hidden controls give the focus back to Play, so OK on a faded screen pauses.
        hasTVPreferredFocus={hidden}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ busy: mode === 'busy' }}
        activeScale={0.9}
        onPress={player.togglePlay}
        onLongPress={() => openPlayerMenu(track)}
        style={styles.play}>
        {mode === 'busy' && <BusyRing size={58} color={colors.onAccent} />}
        <Icon name={mode === 'play' ? 'play' : 'pause'} size={30} color={colors.onAccent} />
      </PressableScale>
      <IconButton icon="play-skip-forward" label="Next" size={28} diameter={52} onPress={player.next} />
      <View>
        <IconButton
          icon="repeat"
          label={REPEAT_LABEL[repeat]}
          color={repeat === 'off' ? colors.textSecondary : colors.accentText}
          onPress={player.cycleRepeat}
        />
        {repeat === 'one' ? (
          <View style={styles.badge} pointerEvents="none">
            <Text style={styles.badgeText}>1</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

function Actions({ track }: { track: AppTrack }) {
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <LikeButton track={track} />
      <IconButton icon="list" label="Queue" onPress={nav.queue} />
      <IconButton icon="lyrics" label="Lyrics" onPress={nav.lyrics} />
      <IconButton icon="add-circle-outline" label="Add to playlist" onPress={() => showSheet(<PlaylistPicker tracks={[track]} />)} />
      <SleepTimerButton />
      <IconButton icon="ellipsis-horizontal" label="More options" onPress={() => openPlayerMenu(track)} />
    </View>
  );
}

function Words({ track, lyrics }: { track: AppTrack; lyrics: Lyrics }) {
  const styles = useStyles();
  const size = useLyricsPrefs((p) => p.size);
  const { font, line } = lyricSize(size);
  if (lyrics.synced?.length) return <SyncedLyrics key={track.key} lines={lyrics.synced} credit={null} onPick={nav.lyrics} />;
  return (
    <ScrollView style={styles.flex} contentContainerStyle={styles.plainBox} showsVerticalScrollIndicator={false}>
      <Text style={[styles.plain, { fontSize: font - 4, lineHeight: line - 2 }]}>{lyrics.plain}</Text>
    </ScrollView>
  );
}

/** Where a song has no words: what comes after it. */
function UpNext() {
  const styles = useStyles();
  const queue = usePlayer((s) => s.queue);
  const index = usePlayer((s) => s.index);
  const next = queue.slice(index + 1, index + 1 + UP_NEXT);
  if (!next.length) return null;
  return (
    <View style={styles.upNext}>
      <Text variant="micro" color="rgba(255,255,255,0.6)">
        UP NEXT
      </Text>
      {next.map((t, i) => (
        <View key={`${t.key}-${i}`} style={styles.upNextRow}>
          <Artwork uri={t.artworkUri} label={t.album || t.title} size={44} radius={radius.sm} recyclingKey={t.key} />
          <View style={styles.flex}>
            <Text variant="bodyStrong" numberOfLines={1}>
              {t.title}
            </Text>
            <Text variant="caption" color="rgba(255,255,255,0.7)" numberOfLines={1}>
              {t.artist}
            </Text>
          </View>
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.bg, overflow: 'hidden' },
  flex: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  columns: { flex: 1, flexDirection: 'row', gap: space.xxl },
  song: { width: 360, alignItems: 'center', justifyContent: 'center', gap: space.sm },
  names: { alignSelf: 'stretch', alignItems: 'center', gap: 2 },
  centerText: { textAlign: 'center' },
  controls: { alignSelf: 'stretch', gap: space.xs },
  words: { flex: 1, justifyContent: 'center', overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.sm },
  play: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
  badge: {
    position: 'absolute',
    top: 6,
    right: 4,
    minWidth: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: colors.onAccent, fontSize: 9, lineHeight: 11, fontWeight: '800' },
  plainBox: { paddingHorizontal: space.xl, paddingVertical: space.lg },
  plain: { color: colors.white, fontWeight: '700', letterSpacing: -0.3 },
  upNext: { paddingHorizontal: space.xl, gap: space.md },
  upNextRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  dim: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: colors.black },
}));
