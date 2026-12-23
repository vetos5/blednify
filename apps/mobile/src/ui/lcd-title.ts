import { formatDuration, type AppTrack } from '@/core';

/** "Artist - Title (4:02)", the way players of the time wrote it. */
export function lcdTitleOf(track: AppTrack): string {
  const name = track.artist ? `${track.artist} - ${track.title}` : track.title;
  return track.durationMs > 0 ? `${name} (${formatDuration(track.durationMs)})` : name;
}
