/**
 * Streaming / download quality: which bitrate to ask the server for, and what comes back. Pure: no stores, no
 * network. The runtime half (current network, saved choices) is stream-quality.ts.
 *
 * Blednify's server converts on request (`/stream?kbps=`, docs/API.md): lossless files, and lossy ones more than
 * 15% above the asked rate, come back as AAC-LC at that rate; anything else is served untouched. A Subsonic server
 * (`maxBitRate`) decides for itself, usually whenever the file is above the cap. A Jellyfin server
 * (`maxStreamingBitrate`) converts lossless files and anything above the cap to AAC at that rate.
 */

export type AudioCaps = {
  ac3: boolean;
  eac3: boolean;
  eac3Joc: boolean;
  ac4: boolean;
  truehd: boolean;
  spatializer: { available: boolean; enabled: boolean };
};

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

/**
 * kbps a download is made at: the Download quality setting, on every server. Navidrome and Jellyfin convert as they send,
 * so such a download is asked for as MP3 (`trackStreamUrl(..., forDownload)`): constant bitrate at the asked rate, a
 * length a player can work out from the file, and it seeks, where their default (Opus, ADTS AAC) has a wrong or no
 * duration. A dropped connection ends the chunked answer in an error, never in a shorter file that looks complete.
 */
export const downloadKbps = (q: StreamQuality | undefined): number | null => kbpsOf(q);

export function parseQuality(v: unknown, fallback: StreamQuality): StreamQuality {
  return v === 'original' || v === 'high' || v === 'normal' || v === 'low' ? v : fallback;
}

export type ServerType = 'blednify' | 'subsonic' | 'jellyfin';

/**
 * What mobile data streams at when the user never chose. A Blednify server keeps converted AAC in its cache, so a
 * converted song seeks like any file. Navidrome and Codetta convert on the fly but can start the stream at a second
 * (`timeOffset`, `canSeekByOffset`: `byOffset` is what `subsonicSeeksByOffset` knows about the saved server), so the app skips
 * ahead in a converted song there too and Normal is safe. Jellyfin and any other Subsonic server convert into a stream
 * nobody can seek in (the song would restart, or the seek is ignored), so there seeking beats saving data until the user opts in.
 */
export const defaultMobileQuality = (server: ServerType, byOffset = false): StreamQuality =>
  server === 'blednify' || (server === 'subsonic' && byOffset) ? 'normal' : 'original';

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
  codec?: string | null;
  mimeType?: string;
  channels?: number | null;
  immersive?: 'atmos' | null;
  bitrate?: number | null;
  lossless?: boolean;
  sizeBytes: number;
  durationMs: number;
};

export function dolbyCodec(source: SourceInfo): 'ac3' | 'eac3' | 'ac4' | 'truehd' | null {
  for (const name of [source.codec, source.mimeType?.replace(/^audio\//i, '')]) {
    const codec = (name ?? '').toLowerCase().replace(/[^a-z0-9+]/g, '');
    if (/^(?:a)?(?:eac3|ec3|dolbydigitalplus|dolbydigital\+)/.test(codec)) return 'eac3';
    if (/^(?:a)?(?:ac3|dolbydigital)/.test(codec)) return 'ac3';
    if (/^(?:a)?ac4/.test(codec)) return 'ac4';
    if (codec.includes('truehd') || codec === 'mlp') return 'truehd';
  }
  return null;
}

export function compatibilityQuality(kbps: number | null, source: SourceInfo | undefined, caps: AudioCaps | null) {
  // Normal streams arrive without a capability check. Avoid parsing their codec twice for every URL.
  if (!caps) return { kbps, convert: false };
  const codec = source && dolbyCodec(source);
  const convert = !!(codec && !caps[codec] && !(codec === 'eac3' && source.immersive === 'atmos' && caps.eac3Joc));
  return { kbps: convert ? QUALITY_KBPS.high : kbps, convert };
}

/**
 * Whether a song that came back as `served` can be sought in. A converted Navidrome or Jellyfin stream is progressive
 * and ignores Range requests: seeking restarts the song from the start. The Blednify server answers Range even for a
 * converted song (it converts into a cached file), and an unconverted file always seeks.
 */
export const canSeekServed = (server: ServerType, served: Served | null): boolean => server === 'blednify' || served === null;

/** The rate a stream URL asked for: `maxBitRate` (Subsonic, kbps) or `maxStreamingBitrate` (Jellyfin, bit/s); null = none. */
export function askedKbpsOf(uri: string): number | null {
  const sub = /[?&]maxBitRate=(\d+)/.exec(uri);
  if (sub) return Number(sub[1]) || null;
  const jf = /[?&]maxStreamingBitrate=(\d+)/.exec(uri);
  return jf ? Math.round(Number(jf[1]) / 1000) || null : null;
}

/** The rate a stream URL of any server asked for (`?kbps=` on a Blednify server too); null = none, i.e. the original. */
export function uriKbps(uri: string): number | null {
  const asked = askedKbpsOf(uri);
  if (asked) return asked;
  const m = /[?&]kbps=(\d+)/.exec(uri);
  return m ? Number(m[1]) || null : null;
}

/** What a converted copy keeps of the original's sample rate: the Blednify server resamples above 48 kHz (transcode.ts). */
export const servedSampleRate = (rate: number, server: ServerType): number | null =>
  server === 'blednify' ? Math.min(rate, 48_000) : null; // other servers: not known, so not shown

const HLS_URL = /\/main\.m3u8(\?|$)/;

const SUBSONIC_STREAM = /\/rest\/stream(\.view)?\?/;

/**
 * Whether a converted stream of this server can be sought by asking it to start at an offset: Navidrome honours
 * `timeOffset` on `stream.view` for audio (probed on 0.65.0: converted output starts at the offset, docs/MOBILE_ARCH.md) and
 * so does Codetta (probed on 0.22.0); other Subsonic servers may ignore it and play from the start. So only a server that
 * said "navidrome" (ping `type`) or lists the OpenSubsonic extension `transcodeOffset` counts: `byOffset`, which
 * subsonic-flavor.ts `subsonicSeeksByOffset` answers (false while that is not known). `uri` must be a Subsonic stream URL.
 */
export const canSeekByOffset = (server: ServerType, byOffset: boolean, uri: string): boolean =>
  server === 'subsonic' && byOffset && SUBSONIC_STREAM.test(uri);

/** `uri` (a Subsonic stream URL) asking the server to start `seconds` into the song; 0 = from the start. */
export function withTimeOffset(uri: string, seconds: number): string {
  const bare = uri.replace(/([?&])timeOffset=[^&]*&?/, '$1').replace(/[?&]$/, '');
  return seconds > 0 ? `${bare}${bare.includes('?') ? '&' : '?'}timeOffset=${Math.floor(seconds)}` : bare;
}

/** Where in the song a stream URL starts (`timeOffset`, seconds → ms); 0 = the start. */
export function uriOffsetMs(uri: string): number {
  const m = /[?&]timeOffset=(\d+)/.exec(uri);
  return m ? Number(m[1]) * 1000 : 0;
}

/**
 * Where a (re)load heading for `positionMs` should start the converted stream: at that second (`timeOffset`) when the
 * stream can't be sought and the server can start anywhere; 0 otherwise (a seek on the loaded song does the job).
 */
export function streamStartMs(positionMs: number, uri: string, t: SourceInfo, server: ServerType, byOffset: boolean): number {
  if (positionMs <= 1_000 || !canSeekByOffset(server, byOffset, uri) || !seekBlockedOnConverted(uri, t, server)) return 0;
  return Math.floor(positionMs / 1000) * 1000;
}

/**
 * What native is told about one song of the window whose stream ExoPlayer can't seek (`seekBlockedOnConverted`): its seeks
 * from outside the app come to JS. `durationMs` is the song's length and `offsetMs` where in the song the loaded stream
 * starts (`timeOffset`), both 0 when JS can't reload the stream at a place (`canSeekByOffset`) or doesn't know the length:
 * the session then offers no seek bar. A converted stream has no length header, so without them the lock screen,
 * notification and car show no duration, no position and no seek control.
 */
export type SeekRelayItem = { uri: string; durationMs: number; offsetMs: number };

/** The relay entry of song `t` loaded from `uri`; null when ExoPlayer seeks that stream itself. */
export function seekRelayItem(uri: string, t: SourceInfo, server: ServerType, byOffset: boolean): SeekRelayItem | null {
  if (!seekBlockedOnConverted(uri, t, server)) return null;
  const scrub = canSeekByOffset(server, byOffset, uri) && t.durationMs > 0;
  return { uri, durationMs: scrub ? Math.round(t.durationMs) : 0, offsetMs: scrub ? uriOffsetMs(uri) : 0 };
}

/**
 * What the browser's media session (lock screen, Control Center, media keys) is told about the playing song. A converted
 * stream started part-way (`timeOffset`) has no length header and its element clock starts at 0 where the stream starts,
 * so the session would show the stream's clock; with the song's relay entry it is the song's own: its length, and the
 * stream's start plus the element's time. Without an entry (a stream the element seeks itself) it is the element's own.
 * null = nothing to show yet (length unknown).
 */
export function sessionPosition(el: { currentTime: number; duration: number }, item: SeekRelayItem | undefined): { duration: number; position: number } | null {
  const time = Number.isFinite(el.currentTime) ? Math.max(0, el.currentTime) : 0;
  if (item && item.durationMs > 0) {
    const duration = item.durationMs / 1000;
    return { duration, position: Math.min(duration, item.offsetMs / 1000 + time) };
  }
  return Number.isFinite(el.duration) && el.duration > 0 ? { duration: el.duration, position: Math.min(time, el.duration) } : null;
}

/** Whether the session's clock for this song is the song's own (`sessionPosition`), so a seek from it is a place in the song. */
export const sessionClockIsSong = (item: SeekRelayItem | undefined): boolean => !!item && item.durationMs > 0;

/**
 * The sentence the streaming-quality rows add on a server that converts as the song plays: where skipping ahead in a
 * converted song still doesn't work (`seekBlockedOnConverted` with no way round it). Navidrome and a server that lists
 * `transcodeOffset` are started at the second (`canSeekByOffset`) and Jellyfin's HLS streams on Android seek, so they get
 * none. `flavor` is the saved Subsonic server's ping `type`: '' when it answered without one (the guard stays), null while
 * it hasn't been asked yet (no sentence: it may well be Navidrome), undefined when no Subsonic login is saved (nothing is
 * known about it). `byOffset` is what `canSeekByOffset` is given (only a server that is known, so true means a known one).
 */
export function skipAheadNote(kind: ServerType, android: boolean, flavor: string | null | undefined, byOffset = false): string {
  if (kind === 'jellyfin') return android ? '' : " Jellyfin converts as the song plays here, so you can't skip ahead in a converted song.";
  if (kind === 'subsonic' && flavor !== undefined && flavor !== null && flavor !== 'navidrome' && !byOffset) {
    return " This server converts as the song plays and can't start a song part-way, so you can't skip ahead in a converted song.";
  }
  return '';
}

/** Shown when a seek is ignored (`seekBlockedOnConverted`). */
export const SEEK_BLOCKED_MESSAGE = 'Skipping ahead needs Original quality on this server';

/** `uri` is the stream a song plays from; true when it is a converted Navidrome / Jellyfin stream that can't be sought. */
export function seekBlockedOnConverted(uri: string | null | undefined, t: SourceInfo, server: ServerType): boolean {
  if (!uri || server === 'blednify') return false;
  // A Jellyfin HLS stream (jellyfin-pure.ts `jellyfinHlsUrl`) is converted too, but lists every segment and seeks.
  if (HLS_URL.test(uri)) return false;
  const kbps = askedKbpsOf(uri);
  return kbps !== null && !canSeekServed(server, predictServed(t, kbps, server, /[?&](?:format=mp3|container=aac)&/.test(uri + "&")));
}

/** Same margin as the Blednify server (apps/server/src/transcode.ts). */
const SKIP_MARGIN = 1.15;

function sourceKbps(t: SourceInfo): number | null {
  if (t.bitrate && t.bitrate > 0) return t.bitrate;
  return t.durationMs > 0 && t.sizeBytes > 0 ? Math.round((t.sizeBytes * 8) / t.durationMs) : null;
}

/** What asking `kbps` is expected to give for this song; null = the original file. */
export function predictServed(t: SourceInfo, kbps: number | null, server: ServerType, compatibility = false): Served | null {
  if (kbps === null) return null;
  if (compatibility) {
    return server === 'blednify' ? { format: 'AAC', kbps }
      : { format: server === 'jellyfin' ? 'AAC' : 'MP3', kbps, estimated: true };
  }
  const have = sourceKbps(t);
  if (server === 'blednify') {
    return (t.channels ?? 0) > 2 || t.lossless || (have !== null && have > kbps * SKIP_MARGIN) ? { format: 'AAC', kbps } : null;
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
  server: ServerType,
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
