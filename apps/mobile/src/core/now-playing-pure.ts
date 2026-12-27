/** When to tell the server what is playing (now-playing.ts), with no React Native imports: test/now-playing.test.ts. */

export type NowPlayingSong = { key: string; title: string; artist: string; album: string; durationMs: number };
/** What the server was last told: the song and the moment it would have started if it had played straight through. */
export type Told = { key: string; startedAt: number } | null;

export const NOW_PLAYING_GUIDE_URL = 'https://github.com/vetos5/blednify/tree/main/tools/discord';

/** A smaller jump is a rebuffer or a clock's rounding, not a seek. */
export const DRIFT_MS = 5_000;

export type NowPlayingStep = 'put' | 'delete' | null;

export function nowPlayingStep(told: Told, song: NowPlayingSong | null, playing: boolean, positionMs: number, now: number): NowPlayingStep {
  if (!song || !playing || !song.title.trim() || !song.artist.trim() || song.durationMs <= 0) return told ? 'delete' : null;
  if (!told || told.key !== song.key) return 'put';
  return Math.abs(now - positionMs - told.startedAt) > DRIFT_MS ? 'put' : null;
}

/** The body of the PUT: the server wants whole numbers and has limits on the text. */
export function nowPlayingBody(song: NowPlayingSong, positionMs: number) {
  const text = (s: string) => s.trim().slice(0, 300);
  const durationMs = Math.round(song.durationMs);
  return {
    title: text(song.title),
    artist: text(song.artist),
    album: text(song.album),
    durationMs,
    positionMs: Math.min(durationMs, Math.max(0, Math.round(positionMs))),
  };
}

/** One line for the program on the computer: where to ask, and the key that opens this device's song only. */
export const statusCode = (server: string, key: string): string => `${server.replace(/\/+$/, '')}#${key}`;
