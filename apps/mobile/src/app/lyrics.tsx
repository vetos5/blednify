import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { ActivityIndicator, BackHandler, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  hasLyrics,
  player,
  useActiveLyric,
  useLyrics,
  usePlayButton,
  usePlayer,
  usePrefetchLyrics,
  type AppTrack,
  type LyricLine,
  type Lyrics,
} from '@/core';
import type { LineRange } from '@/core/lyrics-pure';
import { useLyricsPrefs } from '@/core/lyrics-prefs';
import { showSheet } from '@/ui/overlay';
import { Artwork, ArtworkBackdrop } from '@/ui/components/Artwork';
import { BusyRing } from '@/ui/components/BusyRing';
import { EmptyState } from '@/ui/components/EmptyState';
import { ImmersiveStatusBar } from '@/ui/components/ImmersiveStatusBar';
import { Icon } from '@/ui/components/Icon';
import { IconButton } from '@/ui/components/IconButton';
import { LinePicker, PickerBar } from '@/ui/components/lyrics/LinePicker';
import { LyricsOptions } from '@/ui/components/lyrics/LyricsOptions';
import { ShareView } from '@/ui/components/lyrics/ShareView';
import { lyricSize, SyncedLyrics } from '@/ui/components/lyrics/SyncedLyrics';
import { useKeepScreenOn } from '@/ui/components/lyrics/useKeepScreenOn';
import { PressableScale } from '@/ui/components/PressableScale';
import { PrimaryButton } from '@/ui/components/PrimaryButton';
import { SeekBar } from '@/ui/components/SeekBar';
import { Text } from '@/ui/components/Text';
import { useWideRedirect } from '@/ui/desktop/redirect';
import { haptics } from '@/ui/haptics';
import { useScreenShape } from '@/ui/layout';
import { lyricsSideWidth, readableMargin } from '@/ui/layout-pure';
import { goBack } from '@/ui/nav';
import { ForceDark, gradientFor, makeStyles, radius, space, useColors } from '@/ui/theme';
import { TV_FIRST } from '@/ui/tv/FocusScope';
import { isTv } from '@/ui/tv/tv';

const close = goBack;

/** The widest the lines and controls grow on an upright tablet. */
const TABLET_COLUMN = 700;

/** Immersive screen over artwork: stays dark in light themes. */
export default function LyricsScreen() {
  if (useWideRedirect('lyrics')) return null;
  return (
    <ForceDark>
      <ImmersiveStatusBar />
      <LyricsScreenContent />
    </ForceDark>
  );
}

/** The words that can be shared or translated, one entry per sung line. */
function sungLines(lyrics: Lyrics | null): string[] {
  // Background words stay in brackets, or they would read as part of the line.
  const whole = (l: LyricLine) => (l.back ? `${l.text} ${/^[(（]/.test(l.back.text) ? l.back.text : `(${l.back.text})`}` : l.text);
  if (lyrics?.synced?.length) return lyrics.synced.filter((l) => l.text).map(whole);
  return (lyrics?.plain ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
}

type Picking = { track: string; range: LineRange | null; card: boolean };

function LyricsScreenContent() {
  const styles = useStyles();
  const colors = useColors();
  const current = usePlayer((s) => s.current);
  const { lyrics, isLoading, isError, refetch } = useLyrics(current);
  usePrefetchLyrics(usePlayer((s) => s.queue[s.index + 1]));
  const insets = useSafeAreaInsets();
  const [tint] = gradientFor(current?.album || current?.title || '');
  const keepAwake = useLyricsPrefs((p) => p.keepAwake);
  const isPlaying = usePlayer((s) => s.isPlaying);
  useKeepScreenOn(keepAwake && isPlaying);
  const shape = useScreenShape();
  const { width } = useWindowDimensions();
  // Turned: the song and its controls in a column on the left, the lines on the right at the screen's full height.
  const split = shape.split;
  const leftW = split ? lyricsSideWidth(width) + insets.left : 0;
  const centred = shape.tablet && !split ? readableMargin(width, TABLET_COLUMN) : 0;

  const [picked, setPicked] = useState<Picking | null>(null);
  // Another song started: its lines are not the ones that were being picked.
  const picking = picked && picked.track === current?.key ? picked : null;
  const lines = sungLines(lyrics);

  useEffect(() => {
    if (!picking) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setPicked(picking.card ? { ...picking, card: false } : null);
      return true;
    });
    return () => sub.remove();
  }, [picking]);

  if (!current) {
    return (
      <View style={[styles.root, styles.center]}>
        <EmptyState icon="musical-notes-outline" title="Nothing playing" message="Play a song to see its lyrics.">
          <IconButton icon="chevron-down" label="Close" variant="filled" onPress={close} />
        </EmptyState>
      </View>
    );
  }

  /** `at` is an index into the synced lines: the one that was long-pressed, or -1 for the one being sung. */
  const pick = (at: number | null) => {
    haptics.tap();
    const synced = lyrics?.synced;
    let range: LineRange | null = null;
    if (synced && at !== null) {
      const i = Math.max(0, Math.min(lines.length - 1, synced.slice(0, at + 1).filter((l) => l.text).length - 1));
      range = { from: i, to: i };
    }
    setPicked({ track: current.key, range, card: false });
  };

  return (
    <View style={[styles.root, { backgroundColor: tint }]}>
      <Backdrop track={current} tint={tint} />
      <View style={[styles.header, { paddingTop: insets.top + space.xs }, split && { width: leftW, paddingLeft: insets.left + space.sm }]}>
        <IconButton icon="chevron-down" label="Close lyrics" size={28} onPress={close} />
        <View style={styles.headerSpacer} />
        <View style={styles.headerText}>
          {split ? null : (
            <>
              <Text variant="bodyStrong" numberOfLines={1} style={styles.centerText}>
                {current.title}
              </Text>
              <Text variant="caption" color="rgba(255,255,255,0.75)" numberOfLines={1} style={styles.centerText}>
                {current.artist}
              </Text>
            </>
          )}
        </View>
        {lines.length && !isTv ? <ShareButton synced={lyrics?.synced ?? null} onPick={pick} /> : <View style={styles.headerSpacer} />}
        <IconButton
          icon="ellipsis-horizontal"
          label="Lyrics options"
          onPress={() =>
            showSheet(
              <LyricsOptions
                trackKey={current.key}
                synced={!!lyrics?.synced?.length}
                text={lines.join('\n')}
                onShare={() => pick(lyrics?.synced ? -1 : null)}
              />,
            )
          }
        />
      </View>

      {/* Stays in its place in the tree, so turning the screen keeps the scroll and the picked lines. */}
      <View
        style={[
          styles.body,
          split && [styles.bodySplit, { left: leftW, paddingTop: insets.top, paddingRight: insets.right, paddingBottom: insets.bottom }],
          centred > 0 && { paddingHorizontal: centred },
        ]}>
        {picking ? (
          <LinePicker lines={lines} range={picking.range} onChange={(range) => setPicked({ ...picking, range })} />
        ) : isLoading ? (
          <View style={styles.center}>
            <ActivityIndicator color={colors.white} />
          </View>
        ) : lyrics?.synced?.length ? (
          <SyncedLyrics key={current.key} lines={lyrics.synced} credit={<Credit source={lyrics.source} />} onPick={pick} />
        ) : hasLyrics(lyrics) ? (
          <PlainLyrics key={current.key} lyrics={lyrics!} />
        ) : (
          <NoLyrics track={current} instrumental={!!lyrics?.instrumental} failed={isError} onRetry={refetch} />
        )}
      </View>

      {split ? <SongSlot track={current} width={leftW} left={insets.left} /> : null}

      <View
        style={[
          styles.footer,
          { paddingBottom: insets.bottom + space.md },
          split && { width: leftW, paddingLeft: insets.left + space.xl },
          centred > 0 && { paddingHorizontal: centred + space.xl },
        ]}>
        {picking ? (
          <PickerBar range={picking.range} onCancel={() => setPicked(null)} onShare={() => setPicked({ ...picking, card: true })} />
        ) : (
          <>
            <SeekBar key={current.key} fallbackDurationMs={current.durationMs} />
            <MiniTransport />
          </>
        )}
      </View>

      {picking?.card && picking.range ? (
        <ShareView track={current} lines={lines.slice(picking.range.from, picking.range.to + 1)} onClose={() => setPicked({ ...picking, card: false })} />
      ) : null}
    </View>
  );
}

/** The cover and the song's name between a turned screen's header and controls; the cover only where it fits. */
function SongSlot({ track, width, left }: { track: AppTrack; width: number; left: number }) {
  const styles = useStyles();
  const [height, setHeight] = useState(0);
  const art = Math.floor(Math.min(height - SONG_TEXT, width - left - space.xl * 2, 320));
  return (
    <View style={[styles.song, { width, paddingLeft: left + space.xl }]} onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
      {art >= 72 ? <Artwork uri={track.artworkUri} label={track.album || track.title} size={art} radius={radius.md} recyclingKey={track.key} priority="high" /> : null}
      <View style={styles.songText}>
        <Text variant="bodyStrong" numberOfLines={1} style={styles.centerText}>
          {track.title}
        </Text>
        <Text variant="caption" color="rgba(255,255,255,0.75)" numberOfLines={1} style={styles.centerText}>
          {track.artist}
        </Text>
      </View>
    </View>
  );
}

/** Height kept for the title and artist under that cover; a TV's larger type needs more. */
const SONG_TEXT = isTv ? 60 : 48;

/** Starts picking at the line being sung. Its own component, so the page doesn't re-render as the lines go by. */
function ShareButton({ synced, onPick }: { synced: LyricLine[] | null; onPick: (at: number | null) => void }) {
  const active = useActiveLyric(synced ?? NO_LINES);
  return <IconButton icon="share-outline" label="Share lyrics" size={20} onPress={() => onPick(synced ? active : null)} />;
}

const NO_LINES: LyricLine[] = [];

/** Blurred cover tinted with the album's colour, expanding the lyrics card. */
function Backdrop({ track, tint }: { track: AppTrack; tint: string }) {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <View style={[StyleSheet.absoluteFill, { backgroundColor: tint }]} />
      <ArtworkBackdrop uri={track.artworkUri} blurRadius={90} transition={300} />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: tint, opacity: 0.5 }]} />
      <LinearGradient
        colors={['rgba(0,0,0,0.3)', 'rgba(0,0,0,0.2)', 'rgba(0,0,0,0.65)']}
        locations={[0, 0.45, 1]}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

// --- Plain / none ----------------------------------------------------------------------------

function PlainLyrics({ lyrics }: { lyrics: Lyrics }) {
  const styles = useStyles();
  const size = useLyricsPrefs((p) => p.size);
  const align = useLyricsPrefs((p) => p.align);
  const { font, line } = lyricSize(size);
  return (
    <ScrollView style={styles.flex} contentContainerStyle={styles.lines} showsVerticalScrollIndicator={false}>
      <View style={[styles.notice, align === 'center' && styles.noticeCenter]}>
        <Icon name="time-outline" size={14} color="rgba(255,255,255,0.75)" />
        <Text variant="caption" color="rgba(255,255,255,0.75)">
          These lyrics aren’t synced to the song yet.
        </Text>
      </View>
      <Text style={[styles.plain, { fontSize: font - 4, lineHeight: line - 2, textAlign: align }]}>{lyrics.plain}</Text>
      <Credit source={lyrics.source} />
    </ScrollView>
  );
}

function NoLyrics({ track, instrumental, failed, onRetry }: { track: AppTrack; instrumental: boolean; failed: boolean; onRetry(): void }) {
  const styles = useStyles();
  // Only the places the app actually reads: a sidecar file on the server and on network storage, tags on the phone.
  const hint = track.network
    ? 'Put a .lrc file with the same name next to the song on your network storage to add them.'
    : track.origin === 'local'
      ? 'Add lyrics to the song’s tags to see them here.'
      : 'Put a .lrc file with the same name next to the song on your server to add them.';
  return (
    <View style={[styles.flex, styles.center]}>
      <EmptyState
        icon={instrumental ? 'musical-notes-outline' : failed ? 'cloud-offline-outline' : 'musical-notes-outline'}
        title={instrumental ? 'Instrumental' : failed ? 'Couldn’t load lyrics' : 'No lyrics for this song'}
        message={
          instrumental
            ? 'Just enjoy the music.'
            : failed
              ? 'Check your connection and try again.'
              : hint
        }>
        {failed && !instrumental ? <PrimaryButton label="Try again" icon="refresh" variant="surface" onPress={onRetry} /> : null}
      </EmptyState>
    </View>
  );
}

function Credit({ source }: { source: Lyrics['source'] }) {
  const styles = useStyles();
  if (source !== 'lrclib' && source !== 'amll') return null;
  return (
    <Text variant="caption" color="rgba(255,255,255,0.6)" style={styles.credit}>
      Lyrics from {source === 'amll' ? 'AMLL TTML DB' : 'LRCLIB'}
    </Text>
  );
}

function MiniTransport() {
  const styles = useStyles();
  const colors = useColors();
  const { mode, label } = usePlayButton();
  return (
    <View style={styles.transport}>
      <IconButton icon="play-skip-back" label="Previous" size={28} diameter={52} haptic onPress={player.previous} />
      <PressableScale
        nativeID={TV_FIRST}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ busy: mode === 'busy' }}
        // react-native-web drops accessibilityState.busy; aria-busy reaches the PWA's screen reader too.
        aria-busy={mode === 'busy' || undefined}
        activeScale={0.9}
        onPress={() => {
          haptics.press();
          player.togglePlay();
        }}
        style={styles.playButton}>
        {mode === 'busy' && <BusyRing size={58} color={colors.black} />}
        <Icon name={mode === 'play' ? 'play' : 'pause'} size={30} color={colors.black} />
      </PressableScale>
      <IconButton icon="play-skip-forward" label="Next" size={28} diameter={52} haptic onPress={player.next} />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.bg, overflow: 'hidden' },
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.sm, paddingBottom: space.sm },
  headerText: { flex: 1, minWidth: 0, gap: 1 },
  headerSpacer: { width: 44 },
  noticeCenter: { alignSelf: 'center' },
  centerText: { textAlign: 'center' },
  body: { flex: 1 },
  bodySplit: { position: 'absolute', top: 0, right: 0, bottom: 0 },
  song: { flex: 1, minHeight: 0, alignItems: 'center', justifyContent: 'center', paddingRight: space.xl, gap: space.sm, overflow: 'hidden' },
  songText: { alignSelf: 'stretch' },
  lines: { paddingHorizontal: space.xl, paddingTop: space.lg, gap: space.lg },
  plain: { color: colors.white, fontWeight: '700', letterSpacing: -0.3 },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: space.xs,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  credit: { marginTop: space.lg },
  footer: { paddingHorizontal: space.xl, gap: space.sm },
  transport: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xxl },
  playButton: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
  },
}));
