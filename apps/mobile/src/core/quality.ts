/** Human-readable audio format and a quality verdict for a track. */
import { dolbyCodec, type AudioCaps, type Served, type SourceInfo } from './stream-quality-pure';
import type { AppTrack } from './types';
import { t } from '@/i18n';

/** `reduced`: lower than the file on purpose (the streaming or download quality setting), not a flaw of the file. */
export type QualityLevel = 'lossless' | 'high' | 'low' | 'reduced' | 'unknown';
export type AudioQuality = {
  /** "MP3", "AAC", "FLAC", … */
  format: string;
  /** kbps; estimated from size and length when the server did not report it. */
  kbps: number | null;
  estimated: boolean;
  level: QualityLevel;
  /** kbps from which this format counts as high quality (null for lossless). */
  goodFrom: number | null;
};

const LOSSLESS = new Set(['FLAC', 'ALAC', 'WAV', 'AIFF', 'WavPack', 'APE']);

function formatName(codec: string | null | undefined, mime: string): string {
  const c = (codec ?? '').toLowerCase();
  if (c.includes('layer 3') || c === 'mp3') return 'MP3';
  if (c.includes('aac')) return 'AAC';
  if (c.includes('alac')) return 'ALAC';
  if (c.includes('flac')) return 'FLAC';
  if (c.includes('opus')) return 'Opus';
  if (c.includes('vorbis')) return 'Vorbis';
  if (c.includes('pcm')) return 'WAV';
  if (c.includes('wavpack')) return 'WavPack';
  if (codec?.trim()) return codec.trim();
  const byMime: Record<string, string> = {
    'audio/mpeg': 'MP3',
    'audio/mp4': 'AAC',
    'audio/aac': 'AAC',
    'audio/flac': 'FLAC',
    'audio/ogg': 'Ogg',
    'audio/wav': 'WAV',
    'audio/x-wav': 'WAV',
  };
  return byMime[mime] ?? (mime.replace(/^audio\//, '').toUpperCase() || t('Audio'));
}

/**
 * Format-aware verdict: AAC, Opus and Vorbis are fine from 128 kbps (what YouTube and SoundCloud serve);
 * MP3 and other lossy formats from 192 kbps; lossless always. Small tolerances absorb VBR averages
 * (e.g. 126 kbps Opus).
 */
export function audioQuality(
  track: Pick<AppTrack, 'mimeType' | 'sizeBytes' | 'durationMs'> & Partial<AppTrack>,
  /** What the stream or download really is when it was made below the original (core/stream-quality-pure.ts). */
  served?: Served | null,
): AudioQuality {
  if (served) {
    return { format: served.format ?? t('Transcoded'), kbps: served.kbps, estimated: !!served.estimated, level: 'reduced', goodFrom: null };
  }
  const format = formatName(track.codec, track.mimeType);
  const lossless = track.lossless || LOSSLESS.has(format);
  let kbps = track.bitrate ?? null;
  let estimated = false;
  if (!kbps && track.sizeBytes > 0 && track.durationMs > 0) {
    kbps = Math.round((track.sizeBytes * 8) / track.durationMs);
    estimated = true;
  }
  if (lossless) return { format, kbps, estimated, level: 'lossless', goodFrom: null };
  const goodFrom = format === 'AAC' || format === 'Opus' || format === 'Vorbis' ? 128 : 192;
  const level: QualityLevel = !kbps ? 'unknown' : kbps >= goodFrom * 0.97 ? 'high' : 'low';
  return { format, kbps, estimated, level, goodFrom };
}

/** 44100 → "44.1 kHz". */
export function formatSampleRate(hz: number): string {
  const k = hz / 1000;
  return t('{n} kHz', { n: Number.isInteger(k) ? k : k.toFixed(1) });
}


const surround = (channels: number | null | undefined): '5.1' | '7.1' | null =>
  channels === 6 ? '5.1' : channels === 8 ? '7.1' : null;

/** Identifies the source format. A converted copy must never carry its source's badge. */
export function audioBadge(track: Pick<SourceInfo, 'channels' | 'immersive'>, served?: Served | null) {
  if (served) return null;
  return track.immersive === 'atmos' ? 'Dolby Atmos' : surround(track.channels);
}

export function playbackFormat(
  track: SourceInfo,
  served: Served | null,
  caps: AudioCaps | null,
  compatibility: boolean,
): string | null {
  if (served) {
    return compatibility ? t("Converted to stereo: this phone can't decode it") : null;
  }
  const codec = dolbyCodec(track);
  if (track.immersive === 'atmos') {
    if (!caps || !codec) return null;
    if (codec === 'eac3' && !caps.eac3Joc && caps.eac3) {
      const bed = surround(track.channels);
      return bed ? t('Playing the {layout} core', { layout: bed }) : t('Playing the Dolby Digital Plus core');
    }
    // A decoder and the system spatializer setting cannot confirm that the active route renders objects.
    if (codec === 'eac3' && caps.eac3Joc) return t('Dolby Atmos decoding available');
    return null;
  }
  const layout = surround(track.channels);
  return layout && (!codec || caps?.[codec]) ? t('Playing the {layout} stream', { layout }) : null;
}
