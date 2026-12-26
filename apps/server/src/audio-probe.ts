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

/** MediaInfo reads the AC-4 presentation substream's Dolby Atmos indicator (ETSI TS 103 190-2). */
export async function probeAc4(path: string): Promise<(AudioProbe & { immersive: 'atmos' | null }) | null> {
  try {
    const result = await run(["mediainfo", "--Full", "--Output=JSON", path], { timeoutMs: 10_000 });
    if (result.code !== 0) return null;
    type Ac4Presentation = { DolbyAtmos?: string; ChannelMode?: string };
    const { media } = JSON.parse(result.stdout) as {
      media?: { track?: { "@type": string; Format?: string; Channels?: string; SamplingRate?: string; Duration?: string; BitRate?: string; extra?: Record<string, unknown> & { Presentation?: Ac4Presentation[] } }[] };
    };
    const audio = media?.track?.find((t) => t["@type"] === "Audio");
    if (audio?.Format !== "AC-4") return null;
    // Current MediaInfo JSON groups presentations. Older releases emitted individual extra fields.
    const presentations = audio.extra?.Presentation ?? [];
    const immersive = presentations.some((presentation) => presentation.DolbyAtmos === "Yes") ||
      Object.entries(audio.extra ?? {}).some(([key, value]) =>
        /^Presentation\d+[_ ]+DolbyAtmos$/i.test(key) && value === "Yes");
    const modes: Record<string, number> = { Mono: 1, Stereo: 2, "5.1": 6, "7.1": 8 };
    return {
      codec_name: "ac4",
      channels: Number(audio.Channels) || modes[presentations[0]?.ChannelMode ?? ""],
      sample_rate: audio.SamplingRate,
      duration: audio.Duration ?? media?.track?.find((t) => t["@type"] === "General")?.Duration,
      bit_rate: audio.BitRate,
      immersive: immersive ? 'atmos' : null,
    };
  } catch {
    return null;
  }
}
