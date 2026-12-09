import { useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { View } from 'react-native';

import { dayOf, useListeningSummary, useStatTracks } from '@/core';
import { Loading } from '@/ui/components/Loading';
import { WrappedStory } from '@/ui/components/stats/story/WrappedStory';
import { goBack } from '@/ui/nav';
import { rangeTitle } from '@/ui/stats-range';
import { ForceDark, makeStyles } from '@/ui/theme';

/** Top songs whose covers the story shows (the ranked list and the cover mosaic). */
const COVER_TRACKS = 16;

export default function WrappedScreen() {
  return (
    <ForceDark>
      <Wrapped />
    </ForceDark>
  );
}

function Wrapped() {
  const styles = useStyles();
  const params = useLocalSearchParams<{ from?: string; to?: string; title?: string }>();
  const today = dayOf(new Date());
  const range = useMemo(
    () => ({ from: typeof params.from === 'string' ? params.from : `${today.slice(0, 4)}-01-01`, to: typeof params.to === 'string' ? params.to : today }),
    [params.from, params.to, today],
  );
  const title = typeof params.title === 'string' && params.title ? params.title : rangeTitle(range);
  const { summary } = useListeningSummary(range);

  const tracks = useStatTracks(useMemo(() => summary?.tracks.slice(0, COVER_TRACKS) ?? [], [summary]));
  const artists = useStatTracks(
    useMemo(
      () => (summary ? summary.artists.slice(0, 5).map((a) => ({ key: a.topTrack, info: summary.tracks.find((t) => t.key === a.topTrack)!.info })) : []),
      [summary],
    ),
  );

  if (!summary) {
    return (
      <View style={styles.loading}>
        <Loading />
      </View>
    );
  }
  return <WrappedStory summary={summary} title={title} tracks={tracks} artists={artists} onClose={goBack} />;
}

const useStyles = makeStyles((colors) => ({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.black },
}));
