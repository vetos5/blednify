export type CastClock = { position: number; duration: number; state: string; at: number };

export function castPosition(clock: CastClock, now: number): number {
  const elapsed = clock.state === 'PLAYING' ? Math.max(0, now - clock.at) : 0;
  return Math.min(clock.duration || Infinity, Math.max(0, clock.position + elapsed));
}

/** A change of output caused by a lost connection always leaves local playback paused. */
export function castHandoff(clock: CastClock, now: number, reason: 'phone' | 'lost') {
  return {
    position: castPosition(clock, reason === 'lost' ? clock.at : now),
    playing: reason === 'phone' && clock.state === 'PLAYING',
  };
}

export function castMime(mime: string, codec?: string | null, channels?: number | null, sampleRate?: number | null, bitDepth?: number | null): string | null {
  if ((channels ?? 0) > 2) return null;
  if (mime === 'audio/x-flac') mime = 'audio/flac';
  if (mime === 'audio/x-wav') mime = 'audio/wav';
  if (mime === 'audio/mp3') mime = 'audio/mpeg';
  if (mime === 'audio/x-m4a') mime = 'audio/mp4';
  if (mime === 'audio/flac') return (sampleRate ?? 0) <= 96_000 && (bitDepth ?? 0) <= 24 ? mime : null;
  if (mime === 'audio/mpeg' || mime === 'audio/wav') return mime;
  if (mime === 'audio/ogg' && codec && /opus|vorbis/i.test(codec)) return mime;
  // The server's tag reader calls it "MPEG-4/AAC".
  if (mime === 'audio/mp4' && codec && /(?:^|\/)aac(?:[ -]|$)/i.test(codec)) return mime;
  return null;
}

/** This song can't be cast however often it is tried. Any other failure is the receiver's or the network's. */
export class UncastableError extends Error {}

/**
 * The first song from `start` that `prepare` accepts, going on with `step` past the ones it can't cast. A song asked
 * about once ends the search, so a queue with nothing castable is gone through one time and no more. null: `stale`,
 * the answer isn't wanted any more.
 */
export async function findCastable<K, M>(start: K, { prepare, step, stale }: {
  prepare: (song: K) => Promise<M>;
  step: (from: K) => K | null;
  stale: () => boolean;
}): Promise<{ found: { song: K; media: M } | null; skipped: K[]; reason?: UncastableError } | null> {
  const skipped: K[] = [];
  let reason: UncastableError | undefined;
  for (let song: K | null = start; song !== null && !skipped.includes(song); song = step(song)) {
    try {
      return { found: { song, media: await prepare(song) }, skipped, reason };
    } catch (error) {
      if (!(error instanceof UncastableError)) throw error;
      if (stale()) return null;
      skipped.push(song);
      reason = error;
    }
  }
  return { found: null, skipped, reason };
}

export function skippedNotice(titles: string[]): string {
  return titles.length === 1 ? `Skipped “${titles[0]}”: it can't be cast` : `Skipped ${titles.length} songs that can't be cast`;
}

type CastPlayerStatus = { playerState: string; idleReason?: string; loadingItemId?: number; extendedStatus?: { playerState?: string } };

/**
 * What a receiver's status says about the song it was given. IDLE is not only the end: a receiver stays IDLE while it
 * fetches a song (Google TVs do for seconds), and says INTERRUPTED or FINISHED of the song before. So until the song
 * has `started`, only an error counts.
 */
export function castPhase(status: CastPlayerStatus, started: boolean): 'loading' | 'active' | 'finished' | 'ended' | 'error' {
  if (status.playerState === 'LOADING') return 'loading';
  if (status.playerState !== 'IDLE') return 'active';
  if (status.extendedStatus?.playerState === 'LOADING' || status.loadingItemId !== undefined) return 'loading';
  if (status.idleReason === 'ERROR') return 'error';
  if (!started || !status.idleReason) return 'loading';
  return status.idleReason === 'FINISHED' ? 'finished' : 'ended';
}

/**
 * The state the notification and the lock screen are told. They offer Pause for a song on its way to playing, so one
 * that is still loading and not wanted to play is simply paused.
 */
export function shownCastState(state: string, wantPlay: boolean): string {
  return !wantPlay && (state === 'LOADING' || state === 'BUFFERING') ? 'PAUSED' : state;
}
