import { useLocalTracks, useServerBase } from '@/core';

import { nav } from '../nav';
import { EmptyState } from './EmptyState';
import { PrimaryButton } from './PrimaryButton';

/** Neither a server nor a song on this device: lists have nothing to offer but the way to get music. */
export function useNoMusic(): boolean {
  const base = useServerBase();
  return useLocalTracks().length === 0 && !base;
}

export function NoMusicYet() {
  return (
    <EmptyState icon="musical-notes-outline" title="No music yet" message="Connect your server to see your songs here.">
      <PrimaryButton label="Connect your server" icon="server-outline" onPress={() => nav.settingsPage('server')} />
    </EmptyState>
  );
}
