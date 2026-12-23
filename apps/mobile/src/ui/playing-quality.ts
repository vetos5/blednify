import { useStore } from 'zustand';

import { audioQuality, currentStreamKbps, libIndex, predictServed, startedKbps, useServerKind, type AppTrack } from '@/core';

/** The quality a song plays at: that of the copy on the phone, or what streaming gives, next to the server's original. */
export function usePlayingQuality(track: AppTrack) {
  // The copy on the phone, or what streaming at the current quality gives: not always the server's file.
  const download = useStore(libIndex, (s) => s.downloads.get(track.key));
  const kind = useServerKind();
  // What the song started with (its stream's URL), not the setting as it is now: a change applies from the next song.
  const started = track.origin === 'remote' ? startedKbps(track.key) : undefined;
  const served = download
    ? (download.served ?? null)
    : track.origin === 'remote'
      ? predictServed(track, started === undefined ? currentStreamKbps() : started, kind)
      : null;
  return { download, kind, served, original: audioQuality(track), q: audioQuality(track, served) };
}
