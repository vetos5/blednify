import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { useAllRemoteTracks } from '@/core/catalog';
import { fetchLocalLibrary, toggleLike } from '@/core/library';
import { player } from '@/core/player/engine';
import { playerStore } from '@/core/player/store';
import { roomStore } from '@/core/rooms/client';
import { startCore } from '@/core/startup';
import { dedupeByKey } from '@/core/tracks';
import type { AppTrack } from '@/core/types';
import { Text } from '@/ui/components/Text';
import { makeStyles } from '@/ui/theme';

export default function SurfaceAction() {
  const { command } = useLocalSearchParams<{ command?: string }>();
  if (command === 'continue' || command === 'previous' || command === 'next' || command === 'like') {
    return <PlaybackAction command={command} />;
  }
  if (command === 'shuffle') return <ShuffleLibrary />;
  return <Redirect href="/" />;
}

function PlaybackAction({ command }: { command: 'continue' | 'previous' | 'next' | 'like' }) {
  useEffect(() => {
    let cancelled = false;
    void startCore().then(() => {
      if (cancelled) return;
      if (command === 'like') {
        const song = playerStore.getState().current;
        if (song) void toggleLike(song).catch(() => undefined);
      } else {
        if (command === 'previous') player.previous();
        if (command === 'next') player.next();
        if (command === 'continue' || !roomStore.getState().snapshot) player.play();
      }
      router.replace('/player');
    });
    return () => { cancelled = true; };
  }, [command]);
  return <ActionStatus label="Opening player…" />;
}

function ShuffleLibrary() {
  const { tracks, isLoading } = useAllRemoteTracks();
  const started = useRef(false);
  const [local, setLocal] = useState<AppTrack[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    void startCore().then(fetchLocalLibrary).catch(() => []).then((songs) => {
      if (!cancelled) setLocal(songs);
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (isLoading || !local || started.current) return;
    started.current = true;
    const songs = dedupeByKey([...tracks, ...local]);
    if (songs.length) {
      player.playTracks(songs, undefined, { shuffle: true });
      router.replace('/player');
    } else {
      router.replace({ pathname: '/library', params: { filter: 'songs' } });
    }
  }, [isLoading, local, tracks]);

  return <ActionStatus label="Loading songs…" />;
}

function ActionStatus({ label }: { label: string }) {
  const styles = useStyles();
  return (
    <View style={styles.root}>
      <Text accessibilityLiveRegion="polite">{label}</Text>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
}));
