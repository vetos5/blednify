/** The short format line on the player: what is being played, saying so when it is not the file as it is. */
import type { AudioQuality } from '@/core';
import { t } from '@/i18n';

export function qualityLabel(q: Pick<AudioQuality, 'format' | 'kbps' | 'estimated' | 'level'>): string {
  const rate = q.kbps ? t('{n} kbps', { n: `${q.estimated ? '≈' : ''}${q.kbps}` }) : null;
  // Below the original: a converted stream or download. The format is what arrives, not what the server holds.
  if (q.level === 'reduced') return [t('Converted'), [q.format === 'Transcoded' ? null : q.format, rate].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
  return [q.format, q.level === 'lossless' ? t('Lossless') : rate].filter(Boolean).join(' · ');
}
