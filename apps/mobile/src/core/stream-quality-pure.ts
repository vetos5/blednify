/**
 * Streaming / download quality: which bitrate to ask the server for, and what comes back. Pure: no stores, no
 * network. The runtime half (current network, saved choices) is stream-quality.ts.
 *
 * Blednify's server converts on request (`/stream?kbps=`, docs/API.md): lossless files, and lossy ones more than
 * 15% above the asked rate, come back as AAC-LC at that rate; anything else is served untouched. A Subsonic server
 * (`maxBitRate`) decides for itself, usually whenever the file is above the cap. A Jellyfin server
 * (`maxStreamingBitrate`) converts lossless files and anything above the cap to AAC at that rate.
 */

export type StreamQuality = 'original' | 'high' | 'normal' | 'low';

export const QUALITY_OPTIONS: readonly { value: StreamQuality; label: string }[] = [
  { value: 'original', label: 'Original' },
  { value: 'high', label: 'High' },
  { value: 'normal', label: 'Normal' },
  { value: 'low', label: 'Low' },
];

/** `null` = the file as it is (no parameter is sent). */
export const QUALITY_KBPS: Record<StreamQuality, number | null> = { original: null, high: 256, normal: 160, low: 96 };

export const QUALITY_NAME: Record<StreamQuality, string> = {
  original: 'Original',
  high: 'High (256 kbps)',
  normal: 'Normal (160 kbps)',
  low: 'Low (96 kbps)',
};

export const kbpsOf = (q: StreamQuality | undefined): number | null => (q ? QUALITY_KBPS[q] : null) ?? null;

export function parseQuality(v: unknown, fallback: StreamQuality): StreamQuality {
  return v === 'original' || v === 'high' || v === 'normal' || v === 'low' ? v : fallback;
}

export type NetKind = 'wifi' | 'cellular' | 'unknown';

/** expo-network's `NetworkStateType` names (the enum values are these strings). Wired counts as Wi-Fi. */
export function netKindOf(type: string | null | undefined): NetKind {
  if (type === 'WIFI' || type === 'ETHERNET') return 'wifi';
  if (type === 'CELLULAR') return 'cellular';
  return 'unknown';
}

export type QualityPrefs = { wifi: StreamQuality; mobile: StreamQuality };

const RANK: Record<StreamQuality, number> = { low: 0, normal: 1, high: 2, original: 3 };

/**
 * The quality to stream at. Wi-Fi and mobile data have their own choice; when the network isn't known yet (the app
 * just started) or isn't either, the lower of the two is used, so a metered connection is never guessed to be free.
 * The web app has one choice (browsers can't reliably tell cellular).
 */
export function pickStreamQuality(kind: NetKind, prefs: QualityPrefs, web: boolean): StreamQuality {
  if (web || kind === 'wifi') return prefs.wifi;
  if (kind === 'cellular') return prefs.mobile;
  return RANK[prefs.wifi] <= RANK[prefs.mobile] ? prefs.wifi : prefs.mobile;
}

/** What a stream or download came back as, when it isn't the original file. */
export type Served = {
  /** "AAC", "MP3", …; null when the server didn't say. */
  format: string | null;
  kbps: number;
  /** The server only promised "at most this" (Subsonic). */
  estimated?: boolean;
};

export type SourceInfo = {
  bitrate?: number | null;
  lossless?: boolean;
  sizeBytes: number;
  durationMs: number;
};

/** Same margin as the Blednify server (apps/server/src/transcode.ts). */
const SKIP_MARGIN = 1.15;

function sourceKbps(t: SourceInfo): number | null {
  if (t.bitrate && t.bitrate > 0) return t.bitrate;
  return t.durationMs > 0 && t.sizeBytes > 0 ? Math.round((t.sizeBytes * 8) / t.durationMs) : null;
}

/** What asking `kbps` is expected to give for this song; null = the original file. */
export function predictServed(t: SourceInfo, kbps: number | null, server: 'blednify' | 'subsonic' | 'jellyfin'): Served | null {
  if (kbps === null) return null;
  const have = sourceKbps(t);
  if (server === 'blednify') {
    return t.lossless || (have !== null && have > kbps * SKIP_MARGIN) ? { format: 'AAC', kbps } : null;
  }
  // Jellyfin always converts to AAC (audioCodec=aac) when it converts; the rate is the cap, so it is an estimate.
  if (server === 'jellyfin') return t.lossless || (have !== null && have > kbps) ? { format: 'AAC', kbps, estimated: true } : null;
  return t.lossless || (have !== null && have > kbps) ? { format: null, kbps, estimated: true } : null;
}

/** `X-Stream-Quality` of the Blednify server: "aac-lc; kbps=160" → Served, "original; kbps=…" → null. */
export function parseServedHeader(value: string | null | undefined): Served | null | undefined {
  const m = /^\s*(original|aac-lc)\s*;\s*kbps=(\d+)/i.exec(value ?? '');
  if (!m) return undefined; // not a Blednify answer (an older server, a Subsonic one)
  return m[1]!.toLowerCase() === 'original' ? null : { format: 'AAC', kbps: Number(m[2]) };
}

const FORMAT_BY_MIME: Record<string, string> = {
  'audio/mpeg': 'MP3',
  'audio/mp3': 'MP3',
  'audio/mp4': 'AAC',
  'audio/aac': 'AAC',
  'audio/ogg': 'Opus',
  'audio/opus': 'Opus',
};

/**
 * What a download made at `kbps` really is, from the answer's headers (`X-Stream-Quality`, else Content-Type) with the
 * prediction as the fallback when the server says nothing useful.
 */
export function servedFromAnswer(
  t: SourceInfo & { mimeType: string },
  kbps: number | null,
  server: 'blednify' | 'subsonic' | 'jellyfin',
  answer: { quality?: string | null; contentType?: string | null } | null,
): Served | null {
  if (kbps === null) return null;
  const fromHeader = parseServedHeader(answer?.quality);
  if (fromHeader !== undefined) return fromHeader;
  const predicted = predictServed(t, kbps, server);
  const type = (answer?.contentType ?? '').toLowerCase().split(';')[0]!.trim();
  // The server sent another type than the original file's: it converted, whatever the prediction said.
  if (type && type !== t.mimeType.toLowerCase() && FORMAT_BY_MIME[type]) {
    return { format: FORMAT_BY_MIME[type]!, kbps: Math.min(kbps, sourceKbps(t) ?? kbps), estimated: true };
  }
  return predicted;
}

export const encodeServed = (s: Served | null): string | null => (s ? JSON.stringify(s) : null);

export function decodeServed(raw: string | null | undefined): Served | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<Served>;
    return typeof v.kbps === 'number' && v.kbps > 0
      ? { format: typeof v.format === 'string' ? v.format : null, kbps: v.kbps, ...(v.estimated ? { estimated: true } : null) }
      : null;
  } catch {
    return null;
  }
}
