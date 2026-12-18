/**
 * Plays, now-playing and likes for a server that is not a Blednify one: one entry point for the player and start-up, which
 * hands each call to the sync of whichever kind of server is saved (Navidrome/Subsonic: subsonic-sync.ts, Jellyfin:
 * jellyfin-sync.ts). Each of them does nothing unless its own login is the saved one, so both are always safe to call.
 */
import {
  reportNowPlaying as jellyfinNowPlaying,
  reportPlayed as jellyfinPlayed,
  reportProgress as jellyfinProgress,
  startJellyfinSync,
  syncFavourites,
} from './jellyfin-sync';
import { reportNowPlaying as subsonicNowPlaying, reportPlayed as subsonicPlayed, startSubsonicSync, syncStars } from './subsonic-sync';
import { throttled } from './throttle';
import type { AppTrack } from './types';
import { errorMessage } from './util';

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

/** A server's stars and favourites are read at start-up, when the app comes to the front and after a like here; this is the rest. */
export const LIKES_REFRESH_GAP_MS = 60_000;

/**
 * Asks the saved Navidrome / Codetta / Jellyfin server for the likes made elsewhere (another app, the server's own page),
 * for a screen that shows them (the Liked list) each time it comes into view. At most once a minute, so flipping
 * between tabs costs nothing; the screen updates by itself when something changed. Nothing without a server login.
 */
export const refreshServerLikes = throttled(() => {
  for (const [name, sync] of [['subsonic', syncStars], ['jellyfin', syncFavourites]] as const) {
    void sync().catch((e) => console.warn(`[${name}] likes refresh failed`, errorMessage(e)));
  }
}, LIKES_REFRESH_GAP_MS);
