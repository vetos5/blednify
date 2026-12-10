import { useMemo } from 'react';
import { useStore } from 'zustand';

import { fetchLocalTracksByIds } from './library';
import { libIndex } from './lib-index';
import { MIX_INFO, MIX_MIN, planMixes, type MixEntry, type MixId } from './mixes-plan';
import { allPartitions, statsStore, statToTrack, useStatsParts, useStatsState, useStatTracks } from './stats';
import { dayOf } from './stats-doc';
import { resolveTrack } from './tracks';
import type { AppTrack } from './types';

export { MIX_IDS, MIX_INFO, type MixId } from './mixes-plan';

const NONE: Record<MixId, MixEntry[]> = { 'on-repeat': [], forgotten: [] };

export type Mix = { id: MixId; title: string; description: string; tracks: AppTrack[] };

/** The "Made for you" mixes with enough playable songs to show (none while listening stats are off). */
export function useMixes(): Mix[] {
  const { enabled } = useStatsState();
  const { parts } = useStatsParts();
  const liked = useStore(libIndex, (s) => s.liked);
  const today = dayOf(new Date());
  const plan = useMemo(() => (enabled && parts ? planMixes(parts, today, liked) : NONE), [enabled, parts, today, liked]);
  const onRepeat = useStatTracks(plan['on-repeat']);
  const forgotten = useStatTracks(plan.forgotten);
  return useMemo(() => {
    const out: Mix[] = [];
    for (const [id, tracks] of [
      ['on-repeat', onRepeat],
      ['forgotten', forgotten],
    ] as const) {
      // Songs from another device's library, or with no server to stream from, can't play here.
      const playable = tracks.filter((t) => !!t.streamUri);
      if (playable.length >= MIX_MIN) out.push({ id, ...MIX_INFO[id], tracks: playable });
    }
    return out;
  }, [onRepeat, forgotten]);
}

export function useMix(id: string): Mix | null {
  const mixes = useMixes();
  return mixes.find((m) => m.id === id) ?? null;
}

/** The mixes outside React (Android Auto). */
export async function loadMixes(): Promise<Mix[]> {
  if (!statsStore.getState().enabled) return [];
  const plan = planMixes(await allPartitions(), dayOf(new Date()), libIndex.getState().liked);
  const localIds = Object.values(plan)
    .flat()
    .filter((e) => e.key.startsWith('l:'))
    .map((e) => e.key.slice(2));
  const locals = new Map((localIds.length ? await fetchLocalTracksByIds(localIds) : []).map((t) => [t.key, t]));
  const out: Mix[] = [];
  for (const id of Object.keys(plan) as MixId[]) {
    const tracks = plan[id].map((e) => locals.get(e.key) ?? resolveTrack(statToTrack(e.key, e.info))).filter((t) => !!t.streamUri);
    if (tracks.length >= MIX_MIN) out.push({ id, ...MIX_INFO[id], tracks });
  }
  return out;
}
