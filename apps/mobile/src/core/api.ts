/** Server contract types — mirror of docs/API.md (v1). */
import { Platform } from 'react-native';

import { serverConnectionFailed, serverFetch, serverRequestUrl } from './server-route';
import { getAudioCaps } from './audio-caps';
import { ApiError } from './api-error';
import { coverIdFits } from './cover-ids';
import { JellyfinError, coverId, jellyfinCoverUrl, jellyfinGet, jellyfinHlsUrl, jellyfinStreamUrl } from './jellyfin';
import { getJellyfin, getSubsonic, settingsStore } from './settings';
import { redactSecrets } from './redact';
import { currentStreamKbps } from './stream-quality';
import { compatibilityQuality, dolbyCodec, predictServed, type SourceInfo } from './stream-quality-pure';
import { SubsonicError, subsonicCoverUrl, subsonicGet, subsonicStreamUrl } from './subsonic';
import { t } from '@/i18n';

export type ApiTrack = {
  id: string;
  title: string;
  artist: string;
  album: string;
  albumId: string;
  artistId: string;
  durationMs: number;
  trackNumber: number | null;
  discNumber: number | null;
  year: number | null;
  genre: string | null;
  mimeType: string;
  sizeBytes: number;
  bitrate: number | null;
  hasArtwork: boolean;
  addedAt: string;
  /** The admin changed title/artist/album on the server (older servers omit it). */
  edited?: boolean;
  /** Stream details (older servers omit them). */
  codec?: string | null;
  channels?: number | null;
  immersive?: 'atmos' | null;
  sampleRate?: number | null;
  bitDepth?: number | null;
  lossless?: boolean;
  /** ReplayGain tags (older servers omit them): gain in dB, peak as a linear ratio. */
  rgTrackGain?: number | null;
  rgTrackPeak?: number | null;
  rgAlbumGain?: number | null;
  rgAlbumPeak?: number | null;
};
export type ApiAlbum = {
  id: string;
  title: string;
  artist: string;
  artistId: string;
  year: number | null;
  trackCount: number;
  durationMs: number;
  artworkTrackId: string | null;
};
export type ApiArtist = {
  id: string;
  name: string;
  /** Other spellings shown as this artist (older servers omit it). */
  aliases?: string[];
  /** Other artists were merged into it by the admin. */
  merged?: boolean;
  albumCount: number;
  trackCount: number;
  artworkTrackId: string | null;
};
/** A playlist kept on a Subsonic or Jellyfin server (Navidrome…); Blednify servers have none. */
export type ApiServerPlaylist = {
  id: string;
  name: string;
  /** Username of whoever made it (playlists shared by other users show up too). */
  owner: string | null;
  comment: string | null;
  public: boolean;
  trackCount: number;
  durationMs: number;
  /** Cover id, used like a track id for artwork URLs. */
  artworkTrackId: string | null;
  updatedAt: string;
};
export type ApiServerPlaylistDetail = ApiServerPlaylist & { tracks: ApiTrack[] };
export type ApiPage<T> = { items: T[]; total: number; limit: number; offset: number };
export type ApiHealth = { ok: boolean; name: string; version: string; trackCount?: number; authRequired?: boolean };
export type ApiSearch = { tracks: ApiTrack[]; albums: ApiAlbum[]; artists: ApiArtist[] };

export { ApiError };

const DEFAULT_TIMEOUT_MS = 12_000;

/** Plain-language reason for a server URL that can't work, or null when it looks fine. */
export function serverUrlProblem(url: string): string | null {
  const m = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)/i.exec(url);
  if (!m) return t('Enter an address like https://music.example.com');
  if (!/^https?$/i.test(m[1])) return t('The address must start with http:// or https://');
  if (!m[2]) return t('The address is missing a host name');
  return null;
}

/**
 * Turns low-level fetch failures (expo/fetch's "fetch failed: … Caused by: java.net…",
 * "Network request failed", TLS errors) into a short message a person can act on.
 * The raw error is logged for debugging.
 */
export function toApiError(e: unknown): ApiError {
  if (e instanceof ApiError) return e;
  const raw = redactSecrets(e instanceof Error ? `${e.message} ${String((e as { cause?: unknown }).cause ?? '')}` : String(e));
  console.warn('[api] request failed:', raw);
  const has = (re: RegExp) => re.test(raw);
  if (has(/MalformedURL|unknown protocol|invalid url|cannot be cast to type class java\.net\.URL/i))
    return new ApiError(t('The server address is not valid'));
  if (has(/UnknownHost|Unable to resolve host|ENOTFOUND|No address associated/i))
    return new ApiError(t("Couldn't find that server — check the address"));
  if (has(/ConnectException|ECONNREFUSED|Failed to connect|Connection refused/i))
    return new ApiError(t("Couldn't connect — is the server running?"));
  if (has(/SSL|TLS|certificate|CertPath|handshake/i)) return new ApiError(t('Secure connection failed — check https and the certificate'));
  if (has(/Cleartext HTTP traffic|CLEARTEXT/i)) return new ApiError(t('This server needs https://'));
  if (has(/timeout|timed out|SocketTimeout/i)) return new ApiError(t('Server did not respond in time'));
  if (has(/JSON Parse|Unexpected token|not valid JSON/i))
    return new ApiError(t("That address didn't answer like a {kind} server", { kind: getJellyfin() ? 'Jellyfin' : getSubsonic() ? 'Subsonic' : 'Blednify' }));
  return new ApiError(t("Couldn't reach the server — check the address and your connection"));
}

export function queryString(params: Record<string, string | number | undefined>): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === '') continue;
    parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  }
  return parts.length ? `?${parts.join('&')}` : '';
}

/** GET JSON from `${base}${path}` with a hard timeout; honours an outer AbortSignal (react-query). */
export async function apiGet<T>(
  base: string,
  path: string,
  signal?: AbortSignal,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  token: string = settingsStore.getState().accessToken,
): Promise<T> {
  if (!base) throw new ApiError(t('No server configured'));
  const subsonic = getSubsonic();
  const jellyfin = getJellyfin();
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
    void serverConnectionFailed(serverRequestUrl(base + path));
  }, timeoutMs);
  const onAbort = () => ctrl.abort();
  if (signal?.aborted) ctrl.abort();
  signal?.addEventListener('abort', onAbort);
  try {
    if (subsonic) return await subsonicGet<T>(base, subsonic, path, ctrl.signal);
    if (jellyfin) return await jellyfinGet<T>(base, jellyfin, path, ctrl.signal);
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await serverFetch(base + path, { signal: ctrl.signal, headers });
    if (!res.ok) {
      let message = `HTTP ${res.status}`;
      try {
        const body = (await res.json()) as { error?: unknown };
        if (typeof body?.error === 'string') message = body.error;
      } catch {
        // Non-JSON error body; keep the status text.
      }
      throw new ApiError(message, res.status);
    }
    return (await res.json()) as T;
  } catch (e) {
    if (timedOut) throw new ApiError(t('Server did not respond in time'));
    if (signal?.aborted) throw e;
    if (e instanceof SubsonicError || e instanceof JellyfinError) throw new ApiError(e.message, e.status);
    throw toApiError(e);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

const seg = encodeURIComponent;
/**
 * Where a song streams from. `kbps` is the quality asked for (`?kbps=` on a Blednify server, `maxBitRate` on a Subsonic
 * one, `maxStreamingBitrate` on a Jellyfin one); the default is the streaming quality in force now (Settings → Playback, by network), null = the original file.
 * `source` (the song's details) is given by the player, never by a download: on Android a Jellyfin song the server
 * would convert then streams as HLS, which can be sought (see `jellyfinHlsUrl`); everything else streams as before.
 * `forDownload`: a converted copy that is saved as a file is asked for as MP3 (see `downloadKbps`).
 */
export function trackStreamUrl(base: string, id: string, kbps: number | null = currentStreamKbps(), source?: SourceInfo, forDownload = false): string {
  const choice = compatibilityQuality(kbps, source, source && !forDownload && dolbyCodec(source) ? getAudioCaps(source) : null);
  kbps = choice.kbps;
  const subsonic = getSubsonic();
  if (subsonic) return subsonicStreamUrl(base, subsonic, id, kbps, forDownload || choice.convert);
  const jellyfin = getJellyfin();
  if (jellyfin) {
    if (kbps && source && Platform.OS === 'android' && predictServed(source, kbps, 'jellyfin', choice.convert)) return jellyfinHlsUrl(base, jellyfin, id, kbps);
    return jellyfinStreamUrl(base, jellyfin, id, kbps, forDownload, choice.convert);
  }
  return `${base}/api/tracks/${seg(id)}/stream${kbps ? `?kbps=${kbps}${choice.convert ? '&stereo=1' : ''}` : ''}`;
}
/**
 * A track's cover; on a Subsonic or Jellyfin server `id` may also be a cover id (albums and artists carry one). `albumId`
 * is the song's album, which a Jellyfin song restored from storage needs to find its cover (jellyfin-pure `coverId`).
 * Null for an id the saved server can't have (a song, album or mix of the server used before the last switch): no
 * request is made for it and the cover falls back to its tile.
 */
export function trackArtworkUrl(base: string, id: string, albumId?: string): string | null {
  const kind = getSubsonic() ? 'subsonic' : getJellyfin() ? 'jellyfin' : 'blednify';
  return coverIdFits(kind, kind === 'jellyfin' ? coverId(id, albumId) : id) ? signedCoverUrl(base, id, albumId) : null;
}

/** The cover URL of `id` on the saved server whatever the id's shape; the checked one is `trackArtworkUrl`. */
export function signedCoverUrl(base: string, id: string, albumId?: string): string {
  const subsonic = getSubsonic();
  if (subsonic) return subsonicCoverUrl(base, subsonic, id);
  const jellyfin = getJellyfin();
  if (jellyfin) return jellyfinCoverUrl(base, jellyfin, coverId(id, albumId));
  return `${base}/api/tracks/${seg(id)}/artwork`;
}

export { sizedArtworkUrl } from './cover-size';
