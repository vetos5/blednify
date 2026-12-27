import { useQuery } from '@tanstack/react-query';
import { useStore } from 'zustand';

import { fetchLocalTracksByIds } from '@/core/library';
import { composerCredits } from '@/core/library-browse-pure';
import { libKeys } from '@/core/query-client';
import { getAudioCaps } from '@/core/audio-caps';
import { audioBadge, playbackFormat } from '@/core/quality';
import { compatibilityQuality, dolbyCodec } from '@/core/stream-quality-pure';
import { audioQuality, currentStreamKbps, libIndex, predictServed, startedKbps, useServerKind, type AppTrack } from '@/core';

/** The quality a song plays at: that of the copy on the phone, or what streaming gives, next to the server's original. */
export function usePlayingQuality(track: AppTrack) {
  // The copy on the phone, or what streaming at the current quality gives: not always the server's file.
  const download = useStore(libIndex, (s) => s.downloads.get(track.key));
  const kind = useServerKind();
  // What the song started with (its stream's URL), not the setting as it is now: a change applies from the next song.
  const started = track.origin === 'remote' ? startedKbps(track.key) : undefined;
  const spatial = track.immersive === 'atmos' || track.channels === 6 || track.channels === 8;
  const caps = spatial || dolbyCodec(track) ? getAudioCaps(track) : null;
  const choice = compatibilityQuality(currentStreamKbps(), track, caps);
  const compatibility = track.origin === 'remote' && !download && choice.convert &&
    (started === undefined || started === choice.kbps);
  const served = download
    ? (download.served ?? null)
    : track.origin === 'remote'
      ? predictServed(track, started === undefined ? choice.kbps : started, kind, compatibility)
      : null;
  // Restored queue rows and old likes may lack the tag. Read just this file's metadata, never the whole library.
  const { data: local } = useQuery({
    queryKey: [...libKeys.local, track.key],
    queryFn: async () => (await fetchLocalTracksByIds([track.id]))[0] ?? null,
    enabled: track.origin === 'local' && !track.composer,
    staleTime: Infinity,
  });
  const composers = composerCredits(track.composer ? track : local ?? track).map((c) => c.name);
  const format = playbackFormat(track, served, caps, compatibility);
  const playback = [format, composers.length ? 'Composed by ' + composers.join(', ') : null].filter(Boolean).join('\n');
  return {
    download, kind, served, original: audioQuality(track), q: audioQuality(track, served),
    badge: audioBadge(track, served), playback,
    spatializer: spatial ? caps?.spatializer : undefined, compatibility,
  };
}
