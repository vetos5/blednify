/**
 * ReplayGain from a file's tags: track and album gain (dB) and peak (linear, 1.0 = full scale).
 * music-metadata maps ID3 TXXX, Vorbis/FLAC comments and MP4 freeform atoms to `common.replaygain_*`. Opus files
 * carry EBU R128 gains instead (`R128_TRACK_GAIN` / `R128_ALBUM_GAIN`, Q7.8 dB against -23 LUFS); ReplayGain 2.0
 * uses -18 LUFS, so those become gain = value / 256 + 5.
 */
import type { IAudioMetadata, IRatio } from "music-metadata";

export type ReplayGain = {
  trackGain: number | null;
  trackPeak: number | null;
  albumGain: number | null;
  albumPeak: number | null;
};

export const NO_REPLAYGAIN: ReplayGain = { trackGain: null, trackPeak: null, albumGain: null, albumPeak: null };

/** Tags outside these are nonsense (a 0 or NaN from a broken tagger), not gains. */
const MAX_GAIN_DB = 60;
const MAX_PEAK = 100;

const round = (n: number, digits: number) => Math.round(n * 10 ** digits) / 10 ** digits;

function gainOf(r: IRatio | undefined): number | null {
  const db = r?.dB;
  return typeof db === "number" && Number.isFinite(db) && Math.abs(db) <= MAX_GAIN_DB ? round(db, 2) : null;
}

function peakOf(r: IRatio | undefined): number | null {
  const ratio = r?.ratio;
  return typeof ratio === "number" && Number.isFinite(ratio) && ratio > 0 && ratio <= MAX_PEAK ? round(ratio, 6) : null;
}

/** R128 tag value ("-512", Q7.8 dB against -23 LUFS) → ReplayGain dB. */
function r128Gain(native: IAudioMetadata["native"], id: string): number | null {
  for (const tags of Object.values(native)) {
    const tag = tags.find((t) => t.id.toUpperCase() === id);
    const n = tag ? Number(String(tag.value).trim()) : NaN;
    if (Number.isInteger(n) && Math.abs(n) < 32768) {
      const db = round(n / 256 + 5, 2);
      if (Math.abs(db) <= MAX_GAIN_DB) return db;
    }
  }
  return null;
}

export function replayGainOf(meta: Pick<IAudioMetadata, "common" | "native">): ReplayGain {
  const { common, native } = meta;
  return {
    trackGain: gainOf(common.replaygain_track_gain) ?? r128Gain(native, "R128_TRACK_GAIN"),
    trackPeak: peakOf(common.replaygain_track_peak),
    albumGain: gainOf(common.replaygain_album_gain) ?? r128Gain(native, "R128_ALBUM_GAIN"),
    albumPeak: peakOf(common.replaygain_album_peak),
  };
}
