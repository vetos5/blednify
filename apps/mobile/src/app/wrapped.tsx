import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { cancelAnimation, Easing, FadeIn, FadeInDown, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { dayOf, personaOf, useListeningSummary, useStatTracks, type AppTrack, type Summary } from '@/core';
import { errorMessage } from '@/ui/actions';
import { Artwork } from '@/ui/components/Artwork';
import { BrandMark } from '@/ui/components/BrandMark';
import { IconButton } from '@/ui/components/IconButton';
import { Loading } from '@/ui/components/Loading';
import { PrimaryButton } from '@/ui/components/PrimaryButton';
import { Text } from '@/ui/components/Text';
import { plural } from '@/ui/format';
import { haptics } from '@/ui/haptics';
import { goBack } from '@/ui/nav';
import { showToast } from '@/ui/overlay';
import { shareViewImage } from '@/ui/share-image';
import { hourLabel, listenTime, longDay, minutesOf, rangeTitle, shortDay } from '@/ui/stats-range';
import { ForceDark, makeStyles, radius, space } from '@/ui/theme';

const CARD_MS = 6_500;

/** Deep backgrounds, one per card (story art, the same in every theme). */
const BACKGROUNDS: readonly (readonly [string, string])[] = [
  ['#3A0CA3', '#10002B'],
  ['#D62839', '#3D0B12'],
  ['#0F766E', '#042F2E'],
  ['#C2410C', '#3B1405'],
  ['#1D4ED8', '#0B1640'],
  ['#9D174D', '#2E0717'],
  ['#4D7C0F', '#14240A'],
  ['#7C3AED', '#1E0B3B'],
];

type Card = { key: string; render: (art: StoryArt) => ReactNode };
type StoryArt = { tracks: AppTrack[]; artists: AppTrack[] };

export default function WrappedScreen() {
  return (
    <ForceDark>
      <Story />
    </ForceDark>
  );
}

function Story() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const params = useLocalSearchParams<{ from?: string; to?: string; title?: string }>();
  const today = dayOf(new Date());
  const range = useMemo(
    () => ({ from: typeof params.from === 'string' ? params.from : `${today.slice(0, 4)}-01-01`, to: typeof params.to === 'string' ? params.to : today }),
    [params.from, params.to, today],
  );
  const title = typeof params.title === 'string' && params.title ? params.title : rangeTitle(range);
  const { summary } = useListeningSummary(range);

  const top5 = useMemo(() => summary?.tracks.slice(0, 5) ?? [], [summary]);
  const tracks = useStatTracks(top5);
  const artistTracks = useStatTracks(
    useMemo(
      () => (summary ? summary.artists.slice(0, 5).map((a) => ({ key: a.topTrack, info: summary.tracks.find((t) => t.key === a.topTrack)!.info })) : []),
      [summary],
    ),
  );
  const shareRef = useRef<ComponentRef<typeof View>>(null);
  const [sharing, setSharing] = useState(false);
  const cards = useMemo(() => (summary ? buildCards(summary, title) : []), [summary, title]);

  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const progress = useSharedValue(0);
  const last = cards.length - 1;

  const go = (to: number) => {
    if (to < 0) to = 0;
    if (to > last) return;
    haptics.select();
    setIndex(to);
  };

  useEffect(() => {
    progress.set(0);
  }, [index, progress]);

  useEffect(() => {
    if (!cards.length) return;
    if (index >= last) {
      progress.set(1);
      return;
    }
    if (paused) {
      cancelAnimation(progress);
      return;
    }
    const left = CARD_MS * (1 - progress.get());
    progress.set(withTiming(1, { duration: left, easing: Easing.linear }, (done) => {
      if (done) scheduleOnRN(setIndex, index + 1);
    }));
    return () => cancelAnimation(progress);
  }, [index, paused, cards.length, last, progress]);

  const share = async () => {
    setSharing(true);
    try {
      await shareViewImage(shareRef, `blednify-wrapped-${title.replace(/\W+/g, '-').toLowerCase()}`, `My ${title} on Blednify`);
    } catch (e) {
      showToast(errorMessage(e), 'error');
    } finally {
      setSharing(false);
    }
  };

  if (!summary) {
    return (
      <View style={[styles.root, styles.center]}>
        <Loading />
      </View>
    );
  }

  const bg = BACKGROUNDS[index % BACKGROUNDS.length];
  const art: StoryArt = { tracks, artists: artistTracks };
  const card = cards[index];
  const isLast = index === last;

  return (
    <View style={styles.root}>
      <LinearGradient colors={bg} start={{ x: 0.1, y: 0 }} end={{ x: 0.9, y: 1 }} style={StyleSheet.absoluteFill} />
      <Pressable
        style={StyleSheet.absoluteFill}
        accessibilityRole="button"
        accessibilityLabel={isLast ? 'Story' : 'Next'}
        delayLongPress={220}
        onLongPress={() => setPaused(true)}
        onPressOut={() => setPaused(false)}
        onPress={(e) => go(e.nativeEvent.locationX < width / 3 ? index - 1 : index + 1)}
      />
      <View style={[styles.top, { paddingTop: insets.top + space.sm }]} pointerEvents="box-none">
        <View style={styles.bars} pointerEvents="none">
          {cards.map((c, i) => (
            <Segment key={c.key} state={i < index ? 'done' : i > index ? 'todo' : 'now'} progress={progress} />
          ))}
        </View>
        <View style={styles.topRow} pointerEvents="box-none">
          <BrandMark size={22} />
          <Text variant="micro" color="#FFFFFF" style={styles.brand}>
            {`WRAPPED · ${title.toUpperCase()}`}
          </Text>
          <IconButton icon="close" label="Close" color="#FFFFFF" onPress={goBack} />
        </View>
      </View>

      <View style={[styles.stage, { paddingBottom: insets.bottom + space.xl }]} pointerEvents="box-none">
        {isLast ? (
          <Animated.View key="summary" entering={FadeIn.duration(400)} style={styles.summaryWrap} pointerEvents="box-none">
            <View ref={shareRef} collapsable={false} style={styles.shareCard}>
              <LinearGradient colors={bg} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
              <SummaryCard summary={summary} title={title} art={art} />
            </View>
            <View style={styles.actions}>
              <PrimaryButton label="Share" icon="share-outline" onPress={() => void share()} loading={sharing} style={styles.flex} />
              <PrimaryButton label="Replay" icon="refresh" variant="surface" onPress={() => go(0)} style={styles.flex} />
            </View>
          </Animated.View>
        ) : (
          <View key={card.key} style={styles.cardBody} pointerEvents="none">
            {card.render(art)}
          </View>
        )}
      </View>
    </View>
  );
}

function Segment({ state, progress }: { state: 'done' | 'now' | 'todo'; progress: SharedValue<number> }) {
  const styles = useStyles();
  const fill = useAnimatedStyle(() => ({ width: `${(state === 'done' ? 1 : state === 'todo' ? 0 : progress.value) * 100}%` }));
  return (
    <View style={styles.segment}>
      <Animated.View style={[styles.segmentFill, fill]} />
    </View>
  );
}

// ---------------------------------------------------------------------------------------------
// Cards

/** Lines that rise in one after another. */
function Rise({ i, children, style }: { i: number; children: ReactNode; style?: object }) {
  return (
    <Animated.View entering={FadeInDown.delay(150 + i * 260).duration(520)} style={style}>
      {children}
    </Animated.View>
  );
}

const W = '#FFFFFF';
const W2 = 'rgba(255,255,255,0.78)';

function buildCards(s: Summary, title: string): Card[] {
  const cards: Card[] = [];
  const persona = personaOf(s);
  const empty = s.plays === 0 && s.ms < 60_000;

  cards.push({
    key: 'intro',
    render: () => (
      <View style={cardStyles.centerCol}>
        <Rise i={0}>
          <Text style={cardStyles.kicker} color={W2}>
            {empty ? 'NOT MUCH YET' : /^\d{4}$/.test(title) ? 'YOUR YEAR IN MUSIC' : 'YOUR MUSIC'}
          </Text>
        </Rise>
        <Rise i={1}>
          <Text style={cardStyles.giant} color={W} numberOfLines={2} adjustsFontSizeToFit>
            {title}
          </Text>
        </Rise>
        <Rise i={2}>
          <Text style={cardStyles.lead} color={W2}>
            {empty ? 'Play some songs and come back: your story fills in as you listen.' : 'Let’s look at what kept you company.'}
          </Text>
        </Rise>
      </View>
    ),
  });
  if (empty) return [...cards, { key: 'summary', render: () => null }];

  const minutes = minutesOf(s.ms);
  cards.push({
    key: 'minutes',
    render: () => (
      <View style={cardStyles.col}>
        <Rise i={0}>
          <Text style={cardStyles.lead} color={W2}>
            You listened for
          </Text>
        </Rise>
        <Rise i={1}>
          <Text style={cardStyles.huge} color={W} numberOfLines={1} adjustsFontSizeToFit>
            {minutes.toLocaleString()}
          </Text>
          <Text style={cardStyles.unit} color={W}>
            {minutes === 1 ? 'minute' : 'minutes'}
          </Text>
        </Rise>
        <Rise i={2}>
          <Text style={cardStyles.lead} color={W2}>
            {`${plural(s.plays, 'play')} over ${plural(s.activeDays, 'day')}${s.ms >= 3_600_000 ? `. That’s ${listenTime(s.ms)} of music.` : '.'}`}
          </Text>
        </Rise>
      </View>
    ),
  });

  if (s.tracks[0]) {
    const t0 = s.tracks[0];
    cards.push({
      key: 'top-song',
      render: ({ tracks }) => (
        <View style={cardStyles.centerCol}>
          <Rise i={0}>
            <Text style={cardStyles.kicker} color={W2}>
              YOUR TOP SONG
            </Text>
          </Rise>
          <Rise i={1}>
            <Artwork uri={tracks[0]?.artworkUri} label={t0.info.al || t0.info.t} size={236} radius={radius.lg} priority="high" />
          </Rise>
          <Rise i={2} style={cardStyles.centerText}>
            <Text style={cardStyles.title} color={W} numberOfLines={2}>
              {t0.info.t}
            </Text>
            <Text style={cardStyles.lead} color={W2} numberOfLines={1}>
              {t0.info.a}
            </Text>
          </Rise>
          <Rise i={3}>
            <Text style={cardStyles.pill} color={W}>
              {`${plural(t0.plays, 'play')} · ${listenTime(t0.ms)}`}
            </Text>
          </Rise>
        </View>
      ),
    });
  }

  if (s.tracks.length >= 3) {
    cards.push({
      key: 'top-songs',
      render: ({ tracks }) => (
        <View style={cardStyles.col}>
          <Rise i={0}>
            <Text style={cardStyles.heading} color={W}>
              Your top songs
            </Text>
          </Rise>
          {s.tracks.slice(0, 5).map((t, i) => (
            <Rise key={t.key} i={i + 1} style={cardStyles.listRow}>
              <Text style={cardStyles.rank} color={W}>
                {i + 1}
              </Text>
              <Artwork uri={tracks[i]?.artworkUri} label={t.info.al || t.info.t} size={56} />
              <View style={cardStyles.flex}>
                <Text style={cardStyles.rowTitle} color={W} numberOfLines={1}>
                  {t.info.t}
                </Text>
                <Text style={cardStyles.rowSub} color={W2} numberOfLines={1}>
                  {`${t.info.a} · ${plural(t.plays, 'play')}`}
                </Text>
              </View>
            </Rise>
          ))}
        </View>
      ),
    });
  }

  if (s.artists[0]) {
    const a0 = s.artists[0];
    cards.push({
      key: 'top-artist',
      render: ({ artists }) => (
        <View style={cardStyles.centerCol}>
          <Rise i={0}>
            <Text style={cardStyles.kicker} color={W2}>
              YOUR TOP ARTIST
            </Text>
          </Rise>
          <Rise i={1}>
            <Artwork uri={artists[0]?.artworkUri} label={a0.name} size={220} round fallbackIcon="person" priority="high" />
          </Rise>
          <Rise i={2} style={cardStyles.centerText}>
            <Text style={cardStyles.title} color={W} numberOfLines={2}>
              {a0.name}
            </Text>
          </Rise>
          <Rise i={3}>
            <Text style={cardStyles.lead} color={W2}>
              {`${listenTime(a0.ms)} together, ${plural(a0.plays, 'play')} across ${plural(a0.tracks, 'song')}.`}
            </Text>
          </Rise>
        </View>
      ),
    });
  }

  if (s.artists.length >= 3) {
    cards.push({
      key: 'top-artists',
      render: ({ artists }) => (
        <View style={cardStyles.col}>
          <Rise i={0}>
            <Text style={cardStyles.heading} color={W}>
              Your top artists
            </Text>
          </Rise>
          {s.artists.slice(0, 5).map((a, i) => (
            <Rise key={a.name} i={i + 1} style={cardStyles.listRow}>
              <Text style={cardStyles.rank} color={W}>
                {i + 1}
              </Text>
              <Artwork uri={artists[i]?.artworkUri} label={a.name} size={56} round fallbackIcon="person" />
              <View style={cardStyles.flex}>
                <Text style={cardStyles.rowTitle} color={W} numberOfLines={1}>
                  {a.name}
                </Text>
                <Text style={cardStyles.rowSub} color={W2} numberOfLines={1}>
                  {listenTime(a.ms)}
                </Text>
              </View>
            </Rise>
          ))}
        </View>
      ),
    });
  }

  if (persona) {
    const peak = s.hours.indexOf(Math.max(...s.hours));
    const max = Math.max(1, ...s.hours);
    cards.push({
      key: 'clock',
      render: () => (
        <View style={cardStyles.col}>
          <Rise i={0}>
            <Text style={cardStyles.kicker} color={W2}>
              YOUR LISTENING PERSONALITY
            </Text>
          </Rise>
          <Rise i={1}>
            <Text style={cardStyles.giant} color={W} numberOfLines={1} adjustsFontSizeToFit>
              {persona.title}
            </Text>
          </Rise>
          <Rise i={2}>
            <Text style={cardStyles.lead} color={W2}>
              {`${persona.line} Peak hour: ${hourLabel(peak)}.`}
            </Text>
          </Rise>
          <Rise i={3}>
            <View style={cardStyles.clock}>
              {s.hours.map((ms, h) => (
                <View key={h} style={cardStyles.clockCol}>
                  <View
                    style={[cardStyles.clockBar, { height: ms > 0 ? Math.max(4, (ms / max) * 120) : 2, opacity: h === peak ? 1 : 0.55 }]}
                  />
                </View>
              ))}
            </View>
            <View style={cardStyles.clockAxis}>
              {['12 AM', '6 AM', '12 PM', '6 PM'].map((l) => (
                <Text key={l} style={[cardStyles.rowSub, cardStyles.flex]} color={W2}>
                  {l}
                </Text>
              ))}
            </View>
          </Rise>
        </View>
      ),
    });
  }

  const facts: { big: string; line: string }[] = [];
  if (s.longestStreak && s.longestStreak.days > 1)
    facts.push({ big: plural(s.longestStreak.days, 'day'), line: `in a row with music, ${shortDay(s.longestStreak.from)} – ${shortDay(s.longestStreak.to)}` });
  if (s.busiestDay) facts.push({ big: listenTime(s.busiestDay.ms), line: `on ${longDay(s.busiestDay.day)}, your busiest day` });
  if (s.discoveries > 0) facts.push({ big: plural(s.discoveries, 'song'), line: 'you played for the very first time' });
  if (facts.length) {
    cards.push({
      key: 'facts',
      render: () => (
        <View style={cardStyles.col}>
          <Rise i={0}>
            <Text style={cardStyles.heading} color={W}>
              A few more things
            </Text>
          </Rise>
          {facts.map((f, i) => (
            <Rise key={f.line} i={i + 1} style={cardStyles.fact}>
              <Text style={cardStyles.factBig} color={W} numberOfLines={1} adjustsFontSizeToFit>
                {f.big}
              </Text>
              <Text style={cardStyles.lead} color={W2}>
                {f.line}
              </Text>
            </Rise>
          ))}
        </View>
      ),
    });
  }

  cards.push({ key: 'summary', render: () => null });
  return cards;
}

/** The last card, also the picture that gets shared. */
function SummaryCard({ summary: s, title, art }: { summary: Summary; title: string; art: StoryArt }) {
  const persona = personaOf(s);
  const t0 = art.tracks[0];
  return (
    <View style={cardStyles.summary}>
      <View style={cardStyles.summaryHead}>
        <Artwork uri={t0?.artworkUri} label={s.tracks[0]?.info.al ?? title} size={96} radius={radius.md} />
        <View style={cardStyles.flex}>
          <Text style={cardStyles.kicker} color={W2}>
            MY WRAPPED
          </Text>
          <Text style={[cardStyles.title, cardStyles.left]} color={W} numberOfLines={1} adjustsFontSizeToFit>
            {title}
          </Text>
        </View>
      </View>
      <View style={cardStyles.summaryCols}>
        <View style={cardStyles.flex}>
          <Text style={cardStyles.summaryLabel} color={W2}>
            Top artists
          </Text>
          {s.artists.slice(0, 5).map((a, i) => (
            <Text key={a.name} style={cardStyles.summaryItem} color={W} numberOfLines={1}>
              {`${i + 1}  ${a.name}`}
            </Text>
          ))}
        </View>
        <View style={cardStyles.flex}>
          <Text style={cardStyles.summaryLabel} color={W2}>
            Top songs
          </Text>
          {s.tracks.slice(0, 5).map((t, i) => (
            <Text key={t.key} style={cardStyles.summaryItem} color={W} numberOfLines={1}>
              {`${i + 1}  ${t.info.t}`}
            </Text>
          ))}
        </View>
      </View>
      <View style={cardStyles.summaryCols}>
        <View style={cardStyles.flex}>
          <Text style={cardStyles.summaryLabel} color={W2}>
            Minutes listened
          </Text>
          <Text style={cardStyles.summaryBig} color={W}>
            {minutesOf(s.ms).toLocaleString()}
          </Text>
        </View>
        {persona ? (
          <View style={cardStyles.flex}>
            <Text style={cardStyles.summaryLabel} color={W2}>
              Listening personality
            </Text>
            <Text style={cardStyles.summaryBig} color={W} numberOfLines={1} adjustsFontSizeToFit>
              {persona.title}
            </Text>
          </View>
        ) : null}
      </View>
      <View style={cardStyles.summaryFoot}>
        <BrandMark size={18} />
        <Text style={cardStyles.rowSub} color={W2}>
          Blednify
        </Text>
      </View>
    </View>
  );
}

const cardStyles = StyleSheet.create({
  flex: { flex: 1 },
  col: { gap: space.lg },
  centerCol: { gap: space.lg, alignItems: 'center' },
  centerText: { alignItems: 'center' },
  kicker: { fontSize: 13, lineHeight: 18, fontWeight: '800', letterSpacing: 1.6 },
  giant: { fontSize: 64, lineHeight: 70, fontWeight: '900', letterSpacing: -2.4 },
  huge: { fontSize: 96, lineHeight: 100, fontWeight: '900', letterSpacing: -4, fontVariant: ['tabular-nums'] },
  unit: { fontSize: 28, lineHeight: 32, fontWeight: '800', letterSpacing: -0.8 },
  title: { fontSize: 30, lineHeight: 36, fontWeight: '900', letterSpacing: -1, textAlign: 'center' },
  heading: { fontSize: 34, lineHeight: 40, fontWeight: '900', letterSpacing: -1.2, marginBottom: space.xs },
  lead: { fontSize: 18, lineHeight: 25, fontWeight: '600', letterSpacing: -0.2 },
  pill: {
    fontSize: 15,
    fontWeight: '800',
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.16)',
    overflow: 'hidden',
  },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  rank: { width: 28, fontSize: 22, fontWeight: '900', fontVariant: ['tabular-nums'] },
  rowTitle: { fontSize: 17, lineHeight: 22, fontWeight: '800' },
  rowSub: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  clock: { flexDirection: 'row', alignItems: 'flex-end', height: 124, marginTop: space.md },
  clockCol: { flex: 1, paddingHorizontal: 1.5, justifyContent: 'flex-end' },
  clockBar: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  clockAxis: { flexDirection: 'row', marginTop: space.xs },
  left: { textAlign: 'left' },
  fact: { gap: space.xxs },
  factBig: { fontSize: 44, lineHeight: 50, fontWeight: '900', letterSpacing: -1.6 },
  summary: { padding: space.xl, gap: space.xl },
  summaryHead: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  summaryCols: { flexDirection: 'row', gap: space.lg },
  summaryLabel: { fontSize: 13, fontWeight: '700', marginBottom: space.xs },
  summaryItem: { fontSize: 15, lineHeight: 22, fontWeight: '800' },
  summaryBig: { fontSize: 30, lineHeight: 36, fontWeight: '900', letterSpacing: -1 },
  summaryFoot: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
});

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.black },
  center: { alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1 },
  top: { position: 'absolute', left: 0, right: 0, top: 0, paddingHorizontal: space.md, gap: space.xs, zIndex: 2 },
  bars: { flexDirection: 'row', gap: space.xs },
  segment: { flex: 1, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.3)', overflow: 'hidden' },
  segmentFill: { height: '100%', backgroundColor: '#FFFFFF' },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingLeft: space.xs },
  brand: { flex: 1, letterSpacing: 1.2 },
  stage: { flex: 1, justifyContent: 'center', paddingHorizontal: space.xl, paddingTop: 96 },
  cardBody: { width: '100%', maxWidth: 520, alignSelf: 'center' },
  summaryWrap: { width: '100%', maxWidth: 460, alignSelf: 'center', gap: space.lg },
  shareCard: { borderRadius: radius.xl, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' },
  actions: { flexDirection: 'row', gap: space.md },
}));
