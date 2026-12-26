import { resolve } from "node:path";

import { DEFAULT_TRUSTED_PROXIES, parseTrustedProxies, type TrustedProxies } from "./auth-limit";

export type Config = {
  port: number;
  musicDir: string;
  dataDir: string;
  /** When set, upload/delete/rescan require `Authorization: Bearer <adminToken>`. */
  adminToken: string | null;
  /** Without an admin token, writes are refused (403) unless this is set (`ALLOW_OPEN_WRITES=1`). */
  allowOpenWrites: boolean;
  maxUploadBytes: number;
  /**
   * When set, every read endpoint requires `Authorization: Bearer <listenToken>` (health reports only
   * `authRequired` without it). Use it whenever the server is reachable from outside your LAN.
   */
  listenToken: string | null;
  /**
   * More listeners on one server (`LISTEN_TOKENS="alice:token1,bob:token2"`): each token grants the same read access
   * as `listenToken`, which keeps working next to them. The name is only a label (startup log, error messages).
   */
  listenTokens: { name: string; token: string }[];
  /** Without a listen token the server refuses to start unless this is set (`ALLOW_OPEN_READS=1`). */
  allowOpenReads: boolean;
  /** Look up missing lyrics on lrclib.net (`LYRICS_ONLINE=0` turns it off). */
  lyricsOnline: boolean;
  /** Per-install playlist/likes/stats backups under /api/library (`LIBRARY_BACKUPS=0` turns them off, e.g. a public demo). */
  libraryBackups: boolean;
  lrclibUrl: string;
  /** Playlist imports (Spotify / SoundCloud / YouTube links) via yt-dlp + ffmpeg. */
  imports: {
    enabled: boolean;
    ytdlp: string;
    ffmpeg: string;
    ffprobe: string;
    /** Tracks downloaded in parallel within one import. */
    concurrency: number;
    /** Optional Spotify Web API app credentials: lift the 100-track limit and give album names / covers. */
    spotifyClientId: string | null;
    spotifyClientSecret: string | null;
    /** pip that owns yt-dlp; when set, yt-dlp is upgraded at start and daily (YouTube changes often). */
    ytdlpPip: string | null;
  };
  /** On-demand AAC transcoding of `/stream?kbps=` (transcode.ts). `TRANSCODE=0` turns it off. Required conversions fail. */
  transcode: {
    enabled: boolean;
    /** Cache size limit in bytes (`TRANSCODE_CACHE_MB`, default 2048); least recently used copies go first. */
    cacheBytes: number;
    /** ffmpeg jobs at once. */
    concurrency: number;
    /** Conversions allowed to wait for a free job; beyond that the original is served (`TRANSCODE_QUEUE`, default 32). */
    queue: number;
  };
  /** Built web app (`expo export -p web` output) served at `/`; null when WEB_DIR is unset. */
  webDir: string | null;
  logRequests: boolean;
  /** Minutes between background rescans of the music folder; 0 = only at start and on request (`SCAN_INTERVAL_MIN`). */
  scanIntervalMin: number;
  /** Peers whose CF-Connecting-IP / X-Forwarded-For name the client for the token-guess limit (auth-limit.ts). */
  trustedProxies: TrustedProxies;
};

/**
 * Parses `LISTEN_TOKENS` ("name:token,name:token"; the name ends at the first colon, so a token may contain colons but
 * no comma). Refuses what would silently weaken the setup: an empty name or token, a name or token listed twice, a
 * token equal to ADMIN_TOKEN (a listener could then write) or to LISTEN_TOKEN.
 */
export function parseListenTokens(
  spec: string | undefined,
  others: { adminToken?: string | null; listenToken?: string | null } = {},
): { name: string; token: string }[] {
  const out: { name: string; token: string }[] = [];
  for (const raw of (spec ?? "").split(",")) {
    const entry = raw.trim();
    if (!entry) continue;
    const colon = entry.indexOf(":");
    const name = colon < 0 ? "" : entry.slice(0, colon).trim();
    const token = colon < 0 ? "" : entry.slice(colon + 1).trim();
    if (colon < 0 || !name || !token)
      throw new Error(`LISTEN_TOKENS: "${name || entry}" needs the form name:token, with neither part empty`);
    if (out.some((o) => o.name.toLowerCase() === name.toLowerCase())) throw new Error(`LISTEN_TOKENS: the name "${name}" is listed twice`);
    if (out.some((o) => o.token === token)) throw new Error(`LISTEN_TOKENS: "${name}" has the same token as another listener`);
    if (others.adminToken && token === others.adminToken) throw new Error(`LISTEN_TOKENS: the token of "${name}" is the ADMIN_TOKEN; a listener must not be able to write`);
    if (others.listenToken && token === others.listenToken) throw new Error(`LISTEN_TOKENS: the token of "${name}" is the same as LISTEN_TOKEN`);
    out.push({ name, token });
  }
  return out;
}

function int(name: string, value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new Error(`${name} must be a positive integer, got "${value}"`);
  return n;
}

/** A non-negative integer; 0 is allowed (it means "off" for the setting that uses this). */
function nonNegInt(name: string, value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) throw new Error(`${name} must be a non-negative integer, got "${value}"`);
  return n;
}

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const adminToken = env.ADMIN_TOKEN?.trim() || null;
  const listenToken = env.LISTEN_TOKEN?.trim() || null;
  return {
    port: int("PORT", env.PORT, 8787),
    musicDir: resolve(env.MUSIC_DIR || "./music"),
    dataDir: resolve(env.DATA_DIR || "./data"),
    adminToken,
    listenToken,
    listenTokens: parseListenTokens(env.LISTEN_TOKENS, { adminToken, listenToken }),
    allowOpenWrites: /^(1|true|yes)$/i.test(env.ALLOW_OPEN_WRITES ?? ""),
    allowOpenReads: /^(1|true|yes)$/i.test(env.ALLOW_OPEN_READS ?? ""),
    maxUploadBytes: int("MAX_UPLOAD_MB", env.MAX_UPLOAD_MB, 95) * 1024 * 1024,
    lyricsOnline: !/^(0|false|no|off)$/i.test(env.LYRICS_ONLINE ?? ""),
    libraryBackups: !/^(0|false|no|off)$/i.test(env.LIBRARY_BACKUPS ?? ""),
    lrclibUrl: (env.LRCLIB_URL || "https://lrclib.net").replace(/\/+$/, ""),
    imports: {
      enabled: !/^(0|false|no|off)$/i.test(env.IMPORTS ?? ""),
      ytdlp: env.YTDLP_PATH || "yt-dlp",
      ffmpeg: env.FFMPEG_PATH || "ffmpeg",
      ffprobe: env.FFPROBE_PATH || "ffprobe",
      concurrency: Math.min(int("IMPORT_CONCURRENCY", env.IMPORT_CONCURRENCY, 2), 6),
      spotifyClientId: env.SPOTIFY_CLIENT_ID?.trim() || null,
      spotifyClientSecret: env.SPOTIFY_CLIENT_SECRET?.trim() || null,
      ytdlpPip: env.YTDLP_PIP?.trim() || null,
    },
    transcode: {
      enabled: !/^(0|false|no|off)$/i.test(env.TRANSCODE ?? ""),
      cacheBytes: int("TRANSCODE_CACHE_MB", env.TRANSCODE_CACHE_MB, 2048) * 1024 * 1024,
      concurrency: Math.min(int("TRANSCODE_JOBS", env.TRANSCODE_JOBS, 2), 8),
      queue: nonNegInt("TRANSCODE_QUEUE", env.TRANSCODE_QUEUE, 32),
    },
    webDir: env.WEB_DIR?.trim() ? resolve(env.WEB_DIR.trim()) : null,
    logRequests: env.NODE_ENV !== "test" && env.LOG_REQUESTS !== "0",
    scanIntervalMin: nonNegInt("SCAN_INTERVAL_MIN", env.SCAN_INTERVAL_MIN, 10),
    trustedProxies: parseTrustedProxies(env.TRUSTED_PROXIES?.trim() || DEFAULT_TRUSTED_PROXIES),
  };
}
