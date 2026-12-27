import { Platform, Share, View } from 'react-native';

import { useLite, usePlayer } from '@/core';
import { nudgeLyrics, NUDGE_MS, setLyricsPrefs, useLyricsOffset, useLyricsPrefs, type LyricsAlign, type LyricsSize } from '@/core/lyrics-prefs';
import { errorMessage } from '@/ui/actions';
import { SheetAction, SheetHeader, SheetScrollView } from '@/ui/components/ActionSheet';
import { Chip } from '@/ui/components/Chip';
import { Segmented } from '@/ui/components/Segmented';
import { Text } from '@/ui/components/Text';
import { showToast } from '@/ui/overlay';
import { SwitchRow } from '@/ui/settings/parts';
import { makeStyles, space } from '@/ui/theme';
import { isTv } from '@/ui/tv/tv';

import { CAN_BLUR } from './SyncedLyrics';

const SIZES: readonly { value: LyricsSize; label: string }[] = [
  { value: 's', label: 'Small' },
  { value: 'm', label: 'Medium' },
  { value: 'l', label: 'Large' },
];
const ALIGNS: readonly { value: LyricsAlign; label: string }[] = [
  { value: 'left', label: 'Left' },
  { value: 'center', label: 'Center' },
];

const offsetLabel = (ms: number) => (ms ? `${Math.abs(ms) / 1000} s ${ms > 0 ? 'later' : 'earlier'}` : 'As in the file');

/** The lyrics page's own menu: how the text looks, the song's timing, and what to do with the words. */
export function LyricsOptions({
  trackKey,
  synced,
  text,
  onShare,
}: {
  trackKey: string;
  synced: boolean;
  /** The words as plain text; empty when the song has none. */
  text: string;
  onShare: () => void;
}) {
  const styles = useStyles();
  const lite = useLite();
  const size = useLyricsPrefs((p) => p.size);
  const align = useLyricsPrefs((p) => p.align);
  const blur = useLyricsPrefs((p) => p.blur);
  const guess = useLyricsPrefs((p) => p.guessWords);
  const keepAwake = useLyricsPrefs((p) => p.keepAwake);
  const offset = useLyricsOffset(trackKey);
  // The song moved on while the sheet was open: its words and nudge are not for the new one.
  const same = usePlayer((s) => s.current?.key === trackKey);

  const translate = () => void Share.share({ message: text }, { dialogTitle: 'Translate with' }).catch((e) => showToast(errorMessage(e), 'error'));

  return (
    <SheetScrollView>
      <SheetHeader title="Lyrics" />
      <View style={styles.block}>
        <Text variant="caption">Text size</Text>
        <Segmented label="Text size" options={SIZES} value={size} onChange={(v) => setLyricsPrefs({ size: v })} />
        <Text variant="caption">Alignment</Text>
        <Segmented label="Alignment" options={ALIGNS} value={align} onChange={(v) => setLyricsPrefs({ align: v })} />
        {synced && CAN_BLUR && !lite ? (
          <SwitchRow title="Blur other lines" caption="Only the line being sung stays sharp." value={blur} onChange={(v) => setLyricsPrefs({ blur: v })} />
        ) : null}
        {synced && !lite ? (
          <SwitchRow
            title="Word by word in every song"
            caption="Most lyrics only time whole lines. Their words then light up at an estimated pace."
            value={guess}
            onChange={(v) => setLyricsPrefs({ guessWords: v })}
          />
        ) : null}
        <SwitchRow title="Keep screen on" caption="While this page is open and music plays." value={keepAwake} onChange={(v) => setLyricsPrefs({ keepAwake: v })} />
        {synced && same ? (
          <View style={styles.timing}>
            <View style={styles.timingText}>
              <Text variant="bodyStrong">Timing</Text>
              <Text variant="caption">{offsetLabel(offset)}</Text>
            </View>
            <Chip label="Earlier" onPress={() => nudgeLyrics(trackKey, -NUDGE_MS)} />
            <Chip label="Later" onPress={() => nudgeLyrics(trackKey, NUDGE_MS)} />
          </View>
        ) : null}
      </View>
      {text && same && !isTv ? <SheetAction icon="share-outline" label="Share lyrics as a picture" onPress={onShare} /> : null}
      {text && same && Platform.OS === 'android' && !isTv ? <SheetAction icon="language-outline" label="Translate in another app" onPress={translate} /> : null}
    </SheetScrollView>
  );
}

const useStyles = makeStyles(() => ({
  block: { paddingHorizontal: space.xl, paddingVertical: space.sm, gap: space.sm },
  timing: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 48 },
  timingText: { flex: 1 },
}));
