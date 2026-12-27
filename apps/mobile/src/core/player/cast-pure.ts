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
