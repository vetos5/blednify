/** The short format line on the player: what is being played, saying so when it is not the file as it is. */
import type { AudioQuality } from '@/core';

export function qualityLabel(q: Pick<AudioQuality, 'format' | 'kbps' | 'estimated' | 'level'>): string {
  const rate = q.kbps ? `${q.estimated ? '≈' : ''}${q.kbps} kbps` : null;
  // Below the original: a converted stream or download. The format is what arrives, not what the server holds.
  if (q.level === 'reduced') return ['Converted', [q.format === 'Transcoded' ? null : q.format, rate].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
  return [q.format, q.level === 'lossless' ? 'Lossless' : rate].filter(Boolean).join(' · ');
}
