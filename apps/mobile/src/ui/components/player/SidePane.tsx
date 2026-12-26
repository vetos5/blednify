/** The right half of a landscape tablet's player: the lyrics or what plays next, beside the song. */
import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { hasLyrics, useLyrics, type AppTrack } from '@/core';

import { nav } from '../../nav';
import { ForceDark, makeStyles, radius, space, useColors } from '../../theme';
import { SyncedLyrics } from '../lyrics/SyncedLyrics';
import { Segmented } from '../Segmented';
import { Text } from '../Text';

export type PaneTab = 'lyrics' | 'queue';

const TABS = [
  { value: 'lyrics', label: 'Lyrics' },
  { value: 'queue', label: 'Up next' },
] as const;

export function SidePane({ track, tab, onTab, queue }: { track: AppTrack; tab: PaneTab; onTab: (tab: PaneTab) => void; queue: ReactNode }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const silver = useColors().silver;
  const { lyrics } = useLyrics(track);
  const withLyrics = hasLyrics(lyrics);
  const shown = withLyrics ? tab : 'queue';
  return (
    <View style={[styles.pane, { paddingTop: insets.top + space.sm, paddingRight: insets.right + space.lg }]}>
      {withLyrics ? (
        <View style={styles.tabs}>
          <Segmented label="Beside the song" options={TABS} value={shown} onChange={onTab} />
        </View>
      ) : null}
      {shown === 'queue' ? (
        // The queue's rows are opaque (the swipe action hides behind them), so the whole list gets a panel of its own.
        <View style={[styles.queue, { marginBottom: insets.bottom + space.md }]}>{queue}</View>
      ) : (
        <LyricsPane track={track} silver={silver} />
      )}
    </View>
  );
}

function LyricsPane({ track, silver }: { track: AppTrack; silver: boolean }) {
  const styles = useStyles();
  const { lyrics } = useLyrics(track);
  return (
    // The sung words are white, as on the lyrics page: on the Silver player they sit on a dark screen of their own.
    <ForceDark>
      <View style={[styles.flex, silver && styles.screen]}>
        {lyrics?.synced?.length ? (
          <SyncedLyrics key={track.key} lines={lyrics.synced} credit={null} onPick={() => nav.lyrics()} />
        ) : (
          <ScrollView contentContainerStyle={styles.plain} showsVerticalScrollIndicator={false}>
            <Text variant="subheading" style={styles.words}>
              {lyrics?.plain}
            </Text>
          </ScrollView>
        )}
      </View>
    </ForceDark>
  );
}

const useStyles = makeStyles((colors) => ({
  pane: { flex: 1, minWidth: 0, gap: space.sm },
  tabs: { alignSelf: 'center', width: '100%', maxWidth: 320 },
  flex: { flex: 1 },
  queue: { flex: 1, backgroundColor: colors.bg, borderRadius: radius.lg, overflow: 'hidden', paddingTop: space.xs },
  screen: { backgroundColor: colors.black, borderRadius: radius.lg, overflow: 'hidden', marginBottom: space.lg, opacity: 0.94 },
  plain: { padding: space.xl },
  words: { color: colors.white, lineHeight: 30 },
}));
