import { run } from "./imports/proc";

export type AudioProbe = {
  codec_name?: string;
  profile?: string;
  channels?: number;
  sample_rate?: string;
  bit_rate?: string;
  duration?: string;
};

/** Optional metadata fallback for formats music-metadata cannot demux. No network protocols. */
export async function probeAudio(path: string, ffprobe: string): Promise<AudioProbe | null> {
  try {
    const result = await run([
      ffprobe, "-v", "error", "-protocol_whitelist", "file", "-select_streams", "a:0",
      "-show_entries", "stream=codec_name,profile,channels,sample_rate,bit_rate,duration:format=duration,bit_rate",
      "-of", "json", path,
    ], { timeoutMs: 10_000 });
    if (result.code !== 0) return null;
    const { streams, format } = JSON.parse(result.stdout) as { streams?: AudioProbe[]; format?: AudioProbe };
    return streams?.[0] ? { ...format, ...streams[0] } : null;
  } catch {
    return null;
  }
}
