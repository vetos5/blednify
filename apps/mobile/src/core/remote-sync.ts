/**
 * Plays, now-playing and likes for a server that is not a Blednify one: one entry point for the player and start-up, which
 * hands each call to the sync of whichever kind of server is saved (Navidrome/Subsonic: subsonic-sync.ts, Jellyfin:
 * jellyfin-sync.ts). Each of them does nothing unless its own login is the saved one, so both are always safe to call.
 */
import { reportNowPlaying as jellyfinNowPlaying, reportPlayed as jellyfinPlayed, reportProgress as jellyfinProgress, startJellyfinSync } from './jellyfin-sync';
import { reportNowPlaying as subsonicNowPlaying, reportPlayed as subsonicPlayed, startSubsonicSync } from './subsonic-sync';
import type { AppTrack } from './types';

/** `track` started playing. */
export function reportNowPlaying(track: AppTrack): void {
  subsonicNowPlaying(track);
  jellyfinNowPlaying(track);
}

/** `track` played long enough to count as a play. */
export function reportPlayed(track: AppTrack): void {
  subsonicPlayed(track);
  jellyfinPlayed(track);
}

/** The playing song's position (called with every player status; the sync decides how often to send it). */
export function reportProgress(track: AppTrack, positionMs: number): void {
  jellyfinProgress(track, positionMs);
}

export function startRemoteSync(): void {
  startSubsonicSync();
  startJellyfinSync();
}
