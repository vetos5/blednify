import { LinearGradient } from 'expo-linear-gradient';
import { useMemo, useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  daysWithData,
  dayOf,
  personaOf,
  player,
  useListeningSummary,
  useStatsState,
  useStatTracks,
  type AppTrack,
  type DayRange,
  type Summary,
} from '@/core';
import { Artwork } from '@/ui/components/Artwork';
import { Backdrop } from '@/ui/components/Backdrop';
import { Chip } from '@/ui/components/Chip';
import { EmptyState } from '@/ui/components/EmptyState';
import { Icon } from '@/ui/components/Icon';
import { ListRow } from '@/ui/components/ListRow';
import { Loading } from '@/ui/components/Loading';
import { PressableScale } from '@/ui/components/PressableScale';
import { PrimaryButton } from '@/ui/components/PrimaryButton';
import { ScreenHeader } from '@/ui/components/ScreenHeader';
import { SectionHeader } from '@/ui/components/SectionHeader';
import { MetalCard, SilverWindow, useSilverWindows } from '@/ui/components/SilverWindow';
import { Text } from '@/ui/components/Text';
import { onTrackMore } from '@/ui/components/TrackActions';
import { BarChart, type Bar } from '@/ui/components/stats/BarChart';
import { pickRange } from '@/ui/components/stats/RangePicker';
import { plural } from '@/ui/format';
import { haptics } from '@/ui/haptics';
import { useReadableColumn } from '@/ui/layout';
import { nav } from '@/ui/nav';
import { hourLabel, listenTime, longDay, minutesOf, presetRange, rangeTitle, shortDay, WEEKDAYS, type RangePreset } from '@/ui/stats-range';
import { cardEdge, makeStyles, radius, space, useColors } from '@/ui/theme';
import { locale, t, tn } from '@/i18n';

const TOP = 10;

export default function StatsScreen() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const column = useReadableColumn();
  const { enabled } = useStatsState();
  const [preset, setPreset] = useState<RangePreset>('month');
  const [custom, setCustom] = useState<DayRange | null>(null);
  const today = dayOf(new Date());
  const range = useMemo(() => (preset === 'custom' && custom ? custom : presetRange(preset, today)), [preset, custom, today]);
  const { summary, parts, isLoading } = useListeningSummary(range);

  // Past years with any data get their own chip.
  const years = useMemo(() => {
    const thisYear = today.slice(0, 4);
    const ys = new Set((parts ? daysWithData(parts) : []).map((d) => d.slice(0, 4)).filter((y) => y < thisYear));
    return [...ys].sort().reverse();
  }, [parts, today]);

  const chips: { key: RangePreset; label: string }[] = [
    { key: 'month', label: t('This month') },
    { key: '30d', label: t(t('Last 30 days')) },
    { key: 'year', label: today.slice(0, 4) },
    ...years.map((y) => ({ key: `y${y}` as RangePreset, label: y })),
    { key: 'all', label: t(t('All time')) },
  ];
  const title = rangeTitle(range, preset);

  return (
    <View style={styles.root}>
      <Backdrop />
      <ScreenHeader title={t('Your stats')} />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.chipsScroll}
        contentContainerStyle={[styles.chips, { paddingHorizontal: space.lg }]}>
        {chips.map((c) => (
          <Chip key={c.key} label={c.label} selected={preset === c.key} onPress={() => setPreset(c.key)} />
        ))}
        <Chip
          label={preset === 'custom' && custom ? rangeTitle(custom) : t('Pick dates')}
          icon="time-outline"
          selected={preset === 'custom'}
          onPress={() =>
            pickRange(preset === 'custom' ? custom : null, (r) => {
              setCustom(r);
              setPreset('custom');
            })
          }
        />
      </ScrollView>
      <ScrollView style={styles.flex} contentContainerStyle={[styles.content, column, { paddingBottom: insets.bottom + space.xxl }]}>
        {isLoading || !summary ? (
          <Loading />
        ) : summary.plays === 0 && summary.ms < 60_000 ? (
          <EmptyState
            icon="trending-up"
            title={enabled ? t('Nothing played yet') : t('Listening stats are off')}
            message={
              enabled
                ? title === t(t('All time')) ? t('No music in your history yet. Play some songs and your top songs, artists and Encore show up here.') : t('No music in {period} yet. Play some songs and your top songs, artists and Encore show up here.', { period: title })
                : t('Turn them on in Settings to count what you play from now on.')
            }>
            {!enabled ? <PrimaryButton label={t('Open Settings')} icon="settings-outline" variant="surface" onPress={() => nav.settingsPage('stats')} /> : null}
          </EmptyState>
        ) : (
          <Body summary={summary} title={title} preset={preset} />
        )}
      </ScrollView>
    </View>
  );
}

function Body({ summary: s, title, preset }: { summary: Summary; title: string; preset: RangePreset }) {
  const styles = useStyles();
  const colors = useColors();
  const top = useMemo(() => s.tracks.slice(0, TOP), [s.tracks]);
  const tracks = useStatTracks(top);
  const artistArt = useStatTracks(useMemo(() => s.artists.slice(0, 5).map((a) => ({ key: a.topTrack, info: findInfo(s, a.topTrack) })), [s]));
  const persona = personaOf(s);
  const playable = tracks.filter((t) => !!t.streamUri);

  const hero = (
        <LinearGradient colors={[colors.accent, colors.accentDeep]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
          <View style={styles.flex}>
            <Text variant="micro" color={colors.onAccent} style={styles.heroKicker}>
              {t('YOUR ENCORE')}
            </Text>
            <Text variant="title" color={colors.onAccent} numberOfLines={1}>
              {title}
            </Text>
            <Text variant="caption" color={colors.onAccent}>
              {t('Your top songs, artists and listening habits as a story')}
            </Text>
          </View>
          <View style={[styles.playDisc, { backgroundColor: colors.onAccent }]}>
            <Icon name="play" size={22} color={colors.accentDeep} />
          </View>
        </LinearGradient>
  );

  return (
    <>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={t('Play your {title} Encore', { title })}
        onPress={() => {
          haptics.press();
          nav.wrapped(s.range.from, s.range.to, preset === 'all' ? t('All time') : preset === '30d' ? t('Last 30 days') : undefined);
        }}
        style={colors.silver ? styles.heroSilver : styles.heroWrap}>
        {colors.silver ? <MetalCard>{hero}</MetalCard> : hero}
      </PressableScale>

      <View style={styles.tiles}>
        <Tile value={minutesOf(s.ms).toLocaleString(locale())} label={tn('minute', 'minutes', minutesOf(s.ms))} />
        <Tile value={s.plays.toLocaleString(locale())} label={tn('play', 'plays', s.plays)} />
        <Tile value={s.activeDays.toLocaleString(locale())} label={tn('day listening', 'days listening', s.activeDays)} />
      </View>

      <Section
        title={t('Top songs')}
        actionLabel={playable.length ? t('Play all') : undefined}
        onAction={playable.length ? () => player.playTracks(playable, 0, { shuffle: false }) : undefined}>
        {top.map((t, i) => (
          <TopTrackRow
            key={t.key}
            rank={i + 1}
            track={tracks[i]}
            subtitle={`${t.info.a} · ${plural(t.plays, 'play')}`}
            onPress={() => {
              const at = playable.indexOf(tracks[i]);
              if (at >= 0) player.playTracks(playable, at, { shuffle: false });
            }}
          />
        ))}
      </Section>

      {s.artists.length ? (
        <Section title={t('Top artists')}>
          {s.artists.slice(0, 5).map((a, i) => (
            <ListRow
              key={a.name}
              leading={
                <View style={styles.rankLead}>
                  <Text variant="mono" style={styles.rank}>
                    {i + 1}
                  </Text>
                  <Artwork uri={artistArt[i]?.artworkUri} label={a.name} size={52} round fallbackIcon="person" />
                </View>
              }
              title={a.name}
              subtitle={`${listenTime(a.ms)} · ${plural(a.plays, 'play')} · ${plural(a.tracks, 'song')}`}
            />
          ))}
        </Section>
      ) : null}

      {s.albums.length ? <TopAlbums summary={s} /> : null}

      <View style={styles.card}>
        <Text variant="subheading">{t('When you listen')}</Text>
        {persona ? (
          <Text variant="caption">
            <Text variant="caption" color={colors.accentText} style={styles.bold}>
              {persona.title}.
            </Text>{' '}
            {persona.line}
          </Text>
        ) : null}
        <HoursChart hours={s.hours} />
        <WeekdayChart weekdays={s.weekdays} />
      </View>

      {s.daily.length > 1 ? (
        <View style={styles.card}>
          <Text variant="subheading">{t('Day by day')}</Text>
          <DailyChart summary={s} />
        </View>
      ) : null}

      <View style={styles.highlights}>
        {s.longestStreak ? (
          <Highlight
            icon="trending-up"
            title={plural(s.longestStreak.days, 'day')}
            caption={
              s.longestStreak.days > 1
                ? t('Longest streak, {from} – {to}', { from: shortDay(s.longestStreak.from), to: shortDay(s.longestStreak.to) })
                : t('Longest streak')
            }
          />
        ) : null}
        {s.busiestDay ? <Highlight icon="time-outline" title={listenTime(s.busiestDay.ms)} caption={t('Busiest day, {day}', { day: longDay(s.busiestDay.day) })} /> : null}
        <Highlight icon="sparkles" title={plural(s.discoveries, 'new song')} caption={t('Played for the first time')} />
        <Highlight icon="musical-notes" title={plural(s.tracks.length, 'song')} caption={tn('By {count} artist', 'By {count} artists', s.artists.length)} />
      </View>

      <View style={styles.privacy}>
        <Icon name="shield-checkmark-outline" size={16} color={colors.textTertiary} />
        <Text variant="caption" color={colors.textTertiary} style={styles.flex}>
          {t('Counted on your devices as daily totals. The server only keeps an encrypted copy it can’t read.')}
        </Text>
      </View>
    </>
  );
}

const findInfo = (s: Summary, key: string) => s.tracks.find((t) => t.key === key)!.info;

function TopTrackRow({ rank, track, subtitle, onPress }: { rank: number; track: AppTrack | undefined; subtitle: string; onPress: () => void }) {
  const styles = useStyles();
  if (!track) return null;
  return (
    <ListRow
      leading={
        <View style={styles.rankLead}>
          <Text variant="mono" style={styles.rank}>
            {rank}
          </Text>
          <Artwork uri={track.artworkUri} label={track.album || track.title} size={52} recyclingKey={track.key} />
        </View>
      }
      title={track.title}
      subtitle={subtitle}
      onPress={track.streamUri ? onPress : undefined}
      onLongPress={track.streamUri ? () => onTrackMore(track) : undefined}
    />
  );
}

function TopAlbums({ summary: s }: { summary: Summary }) {
  const styles = useStyles();
  const albums = s.albums.slice(0, 8);
  const art = useStatTracks(useMemo(() => albums.map((a) => ({ key: a.topTrack, info: findInfo(s, a.topTrack) })), [albums, s]));
  return (
    <Section title={t('Top albums')} body="plate">
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.albumRail}>
        {albums.map((a, i) => {
          const t = art[i];
          const open = t && t.albumId ? () => nav.album(t.albumId, t.origin) : undefined;
          return (
            <PressableScale key={`${a.id}${a.title}`} accessibilityRole="button" accessibilityLabel={a.title} onPress={open} style={styles.albumCard}>
              <Artwork uri={t?.artworkUri} label={a.title} size={132} radius={radius.md} />
              <Text variant="bodyStrong" numberOfLines={1}>
                {a.title}
              </Text>
              <Text variant="caption" numberOfLines={1}>
                {plural(a.plays, 'play')}
              </Text>
            </PressableScale>
          );
        })}
      </ScrollView>
    </Section>
  );
}

/** A titled part of the page: a metal window in the Silver theme, a heading over its content in every other. */
function Section({ title, actionLabel, onAction, body, children }: { title: string; actionLabel?: string; onAction?: () => void; body?: 'lcd' | 'plate'; children: ReactNode }) {
  const styles = useStyles();
  if (useSilverWindows())
    return (
      <SilverWindow title={title} actionLabel={actionLabel} onAction={onAction} body={body} bodyStyle={body === 'plate' && styles.plateBody}>
        {children}
      </SilverWindow>
    );
  return (
    <View>
      <SectionHeader title={title} actionLabel={actionLabel} onAction={onAction} />
      {children}
    </View>
  );
}

function Tile({ value, label }: { value: string; label: string }) {
  const styles = useStyles();
  return (
    <View style={styles.tile}>
      <Text variant="heading" numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text variant="caption" numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

function Highlight({ icon, title, caption }: { icon: 'trending-up' | 'time-outline' | 'sparkles' | 'musical-notes'; title: string; caption: string }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={styles.highlight}>
      <Icon name={icon} size={20} color={colors.accentText} />
      <Text variant="bodyStrong">{title}</Text>
      <Text variant="caption">{caption}</Text>
    </View>
  );
}

const peakOf = (xs: readonly number[]) => xs.indexOf(Math.max(...xs));

function HoursChart({ hours }: { hours: readonly number[] }) {
  const peak = peakOf(hours);
  const bars: Bar[] = hours.map((ms, h) => ({ value: ms, label: hourLabel(h), valueLabel: listenTime(ms) }));
  return <BarChart bars={bars} ticks={[0, 6, 12, 18]} highlight={peak} summary={t('Most music around {hour}', { hour: hourLabel(peak) })} />;
}

function WeekdayChart({ weekdays }: { weekdays: readonly number[] }) {
  const peak = peakOf(weekdays);
  const bars: Bar[] = weekdays.map((ms, i) => ({ value: ms, label: t(WEEKDAYS[i]), valueLabel: listenTime(ms) }));
  return <BarChart bars={bars} height={64} ticks={[0, 1, 2, 3, 4, 5, 6]} highlight={peak} summary={t('{day} is your biggest day', { day: t(WEEKDAYS[peak]) })} />;
}

/** Days for short ranges, weeks up to a year, months beyond. */
function DailyChart({ summary: s }: { summary: Summary }) {
  const days = s.daily;
  const span = days.length;
  let bars: Bar[];
  let unit: string;
  if (span <= 62) {
    unit = 'day';
    bars = days.map((d) => ({ value: d.ms, label: shortDay(d.day), valueLabel: listenTime(d.ms) }));
  } else if (span <= 400) {
    unit = 'week';
    bars = [];
    for (let i = 0; i < span; i += 7) {
      const chunk = days.slice(i, i + 7);
      const ms = chunk.reduce((n, d) => n + d.ms, 0);
      bars.push({ value: ms, label: shortDay(chunk[0].day), valueLabel: listenTime(ms) });
    }
  } else {
    unit = 'month';
    const byMonth = new Map<string, number>();
    for (const d of days) byMonth.set(d.day.slice(0, 7), (byMonth.get(d.day.slice(0, 7)) ?? 0) + d.ms);
    bars = [...byMonth].map(([m, ms]) => ({ value: ms, label: rangeTitle({ from: `${m}-01`, to: `${m}-28` }), valueLabel: listenTime(ms) }));
  }
  const n = bars.length;
  const ticks = n <= 7 ? bars.map((_, i) => i) : [0, Math.floor((n - 1) / 2), n - 1];
  const avg = s.ms / Math.max(1, n);
  return (
    <BarChart
      bars={bars}
      ticks={ticks}
      highlight={peakOf(bars.map((b) => b.value))}
      summary={unit === 'day' ? t('About {time} a day on average', { time: listenTime(avg) }) : unit === 'week' ? t('About {time} a week on average', { time: listenTime(avg) }) : t('About {time} a month on average', { time: listenTime(avg) })}
    />
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  bold: { fontWeight: '700' },
  chipsScroll: { flexGrow: 0, flexShrink: 0 },
  chips: { gap: space.sm, paddingBottom: space.md },
  content: { gap: space.xl, paddingTop: space.xs },
  heroWrap: { marginHorizontal: space.lg, borderRadius: radius.xl, overflow: 'hidden' },
  heroSilver: { marginHorizontal: space.sm },
  plateBody: { paddingVertical: space.md },
  hero: { flexDirection: 'row', alignItems: 'center', gap: space.lg, padding: space.xl, minHeight: 132 },
  heroKicker: { opacity: 0.85, marginBottom: space.xs },
  playDisc: { width: 52, height: 52, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  tiles: { flexDirection: 'row', gap: space.sm, marginHorizontal: space.lg },
  tile: {
    flex: 1,
    padding: space.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    ...cardEdge(colors),
  },
  rankLead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  rank: { width: 22, textAlign: 'right' },
  albumRail: { gap: space.md, paddingHorizontal: space.lg },
  albumCard: { width: 132, gap: space.xxs },
  card: {
    marginHorizontal: space.lg,
    padding: space.lg,
    gap: space.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    ...cardEdge(colors),
  },
  highlights: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginHorizontal: space.lg },
  highlight: {
    flexBasis: '48%',
    flexGrow: 1,
    padding: space.md,
    gap: space.xxs,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    ...cardEdge(colors),
  },
  privacy: { flexDirection: 'row', gap: space.sm, marginHorizontal: space.lg, alignItems: 'flex-start' },
}));
