import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, View, type ScrollViewInstance } from 'react-native';
import { useReducedMotion, type SharedValue } from 'react-native-reanimated';

import { hasLyrics, player, useActiveLyric, useLite, useLyrics, type AppTrack, type LyricLine, type Lyrics } from '@/core';
import { guessWords } from '@/core/lyrics-pure';
import { useLyricsPrefs } from '@/core/lyrics-prefs';

import { EmptyState } from '../components/EmptyState';
import { useLyricClock } from '../components/lyrics/useLyricClock';
import { WordLine } from '../components/lyrics/WordLine';
import { seekPlayer } from '../seek';
import { Text } from '../components/Text';
import { makeStyles, space, useColors } from '../theme';
import { Pressable } from './web';

/** After a manual scroll, wait this long before following the song again. */
const HOLD_MS = 3500;

type Size = 'panel' | 'stage';

/** Synced (click a line to jump there) or plain lyrics for the wide layout's panel and Now playing view. */
export function LyricsView({ track, size }: { track: AppTrack; size: Size }) {
  const styles = useStyles();
  const colors = useColors();
  const { lyrics, isLoading, isError } = useLyrics(track);

  if (isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.textSecondary} />
      </View>
    );
  }
  if (lyrics?.synced?.length) return <Synced key={track.key} lines={lyrics.synced} source={lyrics.source} size={size} />;
  if (hasLyrics(lyrics)) return <Plain key={track.key} lyrics={lyrics!} size={size} />;
  const instrumental = !!lyrics?.instrumental;
  return (
    <View style={styles.center}>
      <EmptyState
        icon={isError ? 'cloud-offline-outline' : 'musical-notes-outline'}
        title={instrumental ? 'Instrumental' : isError ? 'Couldn’t load lyrics' : 'No lyrics for this song'}
        message={
          instrumental
            ? 'Just enjoy the music.'
            : isError
              ? 'Check the connection to your server.'
              : 'Put a .lrc file with the same name next to the song on your server to add them.'
        }
      />
    </View>
  );
}

function Synced({ lines: given, source, size }: { lines: LyricLine[]; source: Lyrics['source']; size: Size }) {
  const styles = useStyles();
  const lite = useLite();
  const reduced = useReducedMotion();
  const calm = lite || reduced;
  // The same word-by-word rules as the phone's lyrics page (SyncedLyrics).
  const guess = useLyricsPrefs((p) => p.guessWords) && !lite;
  const lines = useMemo(() => (guess ? guessWords(given) : given), [guess, given]);
  const clock = useLyricClock(!calm && lines.some((l) => l.words || l.back?.words));
  const scroll = useRef<ScrollViewInstance>(null);
  const ys = useRef<number[]>([]);
  const laidOut = useRef(0);
  const holdUntil = useRef(0);
  const placed = useRef(false);
  const [ready, setReady] = useState(false);
  const [viewport, setViewport] = useState(400);
  const active = useActiveLyric(lines);
  const activeMs = lines[active]?.timeMs;

  const follow = (i: number, animated: boolean) => {
    const y = ys.current[Math.max(0, i)];
    if (y === undefined) return false;
    scroll.current?.scrollTo({ y: Math.max(0, y - viewport * 0.32), animated });
    return true;
  };

  useEffect(() => {
    if (Date.now() < holdUntil.current) return;
    if (follow(active, placed.current)) placed.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follow reads refs; re-run only when the line changes
  }, [active, viewport, ready]);

  const measure = (i: number, y: number) => {
    if (ys.current[i] === undefined && ++laidOut.current === lines.length) setReady(true);
    ys.current[i] = y;
  };

  const seek = (i: number) => {
    holdUntil.current = 0;
    if (!seekPlayer(lines[i].timeMs)) return;
    player.play();
    follow(i, true);
  };

  return (
    <ScrollView
      ref={scroll}
      style={styles.flex}
      contentContainerStyle={[size === 'stage' ? styles.stageLines : styles.panelLines, { paddingBottom: viewport * 0.55 }]}
      showsVerticalScrollIndicator={false}
      onLayout={(e) => setViewport(e.nativeEvent.layout.height)}
      // A wheel scroll by hand pauses auto-follow for a moment.
      {...({ onWheel: () => (holdUntil.current = Date.now() + HOLD_MS) } as object)}>
      {lines.map((l, i) => (
        <Line
          key={i}
          index={i}
          line={l}
          size={size}
          state={l.timeMs === activeMs ? 'active' : i < active ? 'past' : 'future'}
          nextMs={lines.find((n, j) => j > i && n.timeMs > l.timeMs)?.timeMs}
          calm={calm}
          clock={clock}
          onPress={seek}
          onMeasure={measure}
        />
      ))}
      <Credit source={source} />
    </ScrollView>
  );
}

type LineState = 'past' | 'active' | 'future';

const Line = memo(function Line({
  index,
  line,
  size,
  state,
  nextMs,
  calm,
  clock,
  onPress,
  onMeasure,
}: {
  index: number;
  line: LyricLine;
  size: Size;
  state: LineState;
  nextMs: number | undefined;
  calm: boolean;
  clock: SharedValue<number>;
  onPress: (i: number) => void;
  onMeasure: (i: number, y: number) => void;
}) {
  const styles = useStyles();
  const colors = useColors();
  const active = state === 'active';
  const words = { sung: active ? colors.text : colors.textSecondary, unsung: active ? colors.textTertiary : colors.textSecondary };
  const main = size === 'stage' ? styles.stageLine : styles.panelLine;
  const small = size === 'stage' ? styles.stageUnder : styles.panelUnder;
  const under = [small, { color: words.sung }];
  const extra = [line.romanized, line.translation].filter(Boolean).join('\n');
  const part = { nextMs, active, calm, clock, colors: words, align: 'left' as const };
  return (
    <Pressable
      onPress={() => onPress(index)}
      onLayout={(e) => onMeasure(index, e.nativeEvent.layout.y)}
      accessibilityRole="button"
      accessibilityLabel={[line.text, line.back?.text, line.romanized, line.translation].filter(Boolean).join('. ') || 'Instrumental break'}
      accessibilityState={{ selected: active }}>
      {({ hovered }) => (
        <View style={[styles.lineBox, { opacity: active || hovered ? 1 : state === 'past' ? 0.6 : colors.isLight ? 0.6 : 0.45 }]}>
          {line.text ? (
            <WordLine {...part} part={line} style={main} fontSize={main.fontSize} />
          ) : (
            <Text style={[main, { color: words.sung }]}>♪</Text>
          )}
          {line.back ? <WordLine {...part} part={line.back} style={under} fontSize={small.fontSize} /> : null}
          {extra ? <Text style={under}>{extra}</Text> : null}
        </View>
      )}
    </Pressable>
  );
});

function Plain({ lyrics, size }: { lyrics: Lyrics; size: Size }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <ScrollView style={styles.flex} contentContainerStyle={size === 'stage' ? styles.stageLines : styles.panelLines}>
      <Text variant="caption" color={colors.textTertiary}>
        These lyrics aren’t synced to the song yet.
      </Text>
      <Text style={[size === 'stage' ? styles.stagePlain : styles.panelPlain, { color: colors.text }]}>{lyrics.plain}</Text>
      <Credit source={lyrics.source} />
    </ScrollView>
  );
}

function Credit({ source }: { source: Lyrics['source'] }) {
  const styles = useStyles();
  if (source !== 'lrclib' && source !== 'amll') return null;
  return (
    <Text variant="caption" style={styles.credit}>
      Lyrics from {source === 'amll' ? 'AMLL TTML DB' : 'LRCLIB'}
    </Text>
  );
}

const useStyles = makeStyles((colors) => ({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.lg },
  panelLines: { paddingHorizontal: space.lg, paddingTop: space.md, gap: space.md },
  stageLines: { paddingHorizontal: space.xl, paddingTop: space.xxl, gap: space.lg },
  panelLine: { fontSize: 20, lineHeight: 27, fontWeight: '800', letterSpacing: -0.3 },
  stageLine: { fontSize: 34, lineHeight: 44, fontWeight: '800', letterSpacing: -0.8 },
  lineBox: { maxWidth: 760, transitionProperty: 'opacity', transitionDuration: '260ms', cursor: 'pointer' } as object,
  panelUnder: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  stageUnder: { fontSize: 20, lineHeight: 28, fontWeight: '600', letterSpacing: -0.2 },
  panelPlain: { fontSize: 17, lineHeight: 26, fontWeight: '600' },
  stagePlain: { fontSize: 24, lineHeight: 36, fontWeight: '700', maxWidth: 760 },
  credit: { marginTop: space.lg, color: colors.textTertiary },
}));
