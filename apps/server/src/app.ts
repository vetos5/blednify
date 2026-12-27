import { createRooms, ROOMS_VERSION, type RoomConnection } from "./rooms";
import type { Server } from "bun";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { Hono, type Context, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { compress } from "hono/compress";
import { cors } from "hono/cors";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import pkg from "../package.json";
import { ArtworkCache } from "./artwork";
import { PathClaimer, sanitizeFileName } from "./claim";
import type { Config } from "./config";
import { openDb, type Db } from "./db";
import { audioMime } from "./ids";
import { Importer, LinkError } from "./imports/importer";
import { Library, LibraryError, toTrack } from "./library";
import { AuthLimiter, clientKey } from "./auth-limit";
import { nowPlayingRoutes } from "./now-playing";
import { userLibraryRoutes } from "./user-library";
import { CHALLENGES_PER_MINUTE, homeKey, homeProof, instanceId, isLanCaller, NONCE_RE } from "./home";
import { LyricsService } from "./lyrics";
import { InvalidAudioError, Scanner } from "./scanner";
import { castContentType, castSigner } from "./cast-url";
import { serveFile } from "./serve-file";
import { decide, Transcoder } from "./transcode";
import { serveWeb } from "./web";

export { sanitizeFileName } from "./claim";

export const VERSION: string = pkg.version;

export type AppContext = {
  config: Config;
  db: Db;
  lib: Library;
  scanner: Scanner;
  art: ArtworkCache;
  lyrics: LyricsService;
  claims: PathClaimer;
  importer: Importer;
  /** null when `TRANSCODE=0`. */
  transcoder: Transcoder | null;
};

export function createContext(config: Config): AppContext {
  const db = openDb(config.dataDir);
  const lib = new Library(db);
  const art = new ArtworkCache(join(config.dataDir, "art"));
  const scanner = new Scanner(config.musicDir, lib, art, config.imports.ffprobe);
  const lyrics = new LyricsService(db, { online: config.lyricsOnline, lrclibUrl: config.lrclibUrl });
  const claims = new PathClaimer(config.musicDir, lib);
  const importer = new Importer({ config, db, lib, scanner, claims });
  const transcoder = config.transcode.enabled
    ? new Transcoder({
        dir: join(config.dataDir, "transcode"),
        ffmpeg: config.imports.ffmpeg,
        cacheBytes: config.transcode.cacheBytes,
        concurrency: config.transcode.concurrency,
        maxQueue: config.transcode.queue,
      })
    : null;
  // Derived artist/album data follows the current rules (and fills in after a schema upgrade).
  lib.rebuildAggregates();
  return { config, db, lib, scanner, art, lyrics, claims, importer, transcoder };
}

const IMMUTABLE = "public, max-age=31536000, immutable";
const ART_CACHE = "public, max-age=2592000";
// With a listen token, responses are per-user content: keep them out of shared caches (e.g. Cloudflare's).
const IMMUTABLE_PRIVATE = "private, max-age=31536000, immutable";
/** The original sent in place of a conversion that could not be made (transcode.ts): short-lived, the same URL may convert later. */
const FALLBACK_CACHE = "private, max-age=60";
const ART_CACHE_PRIVATE = "private, max-age=2592000";
const ID_RE = /^[0-9a-f]{16}$/;

const fail = (status: 400 | 401 | 403 | 404 | 409 | 413 | 415 | 422, error: string): never => {
  throw new HTTPException(status, { message: error });
};

const qString = z.string().trim().max(200).optional();
const limitParam = (def: number, max: number) =>
  z.coerce.number().int().min(1).default(def).transform((n) => Math.min(n, max));
const offsetParam = z.coerce.number().int().min(0).default(0);

const tracksQuery = z.object({
  q: qString,
  limit: limitParam(50, 500),
  offset: offsetParam,
  sort: z.enum(["added", "title", "artist"]).optional(),
});
const folderQuery = z.object({
  folder: z.string().max(4096).refine((path) => path === "" || path.split("/").every((part) =>
    part && part !== "." && part !== ".." && !/[\\:]/.test(part) && !part.includes(String.fromCharCode(0)))).default(""),
  flat: z.enum(["0", "1"]).default("0").transform((value) => value === "1"),
  limit: limitParam(100, 500),
  offset: offsetParam,
});
const pageQuery = z.object({ q: qString, limit: limitParam(50, 500), offset: offsetParam });
const searchQuery = z.object({ q: z.string().max(200).default(""), limit: limitParam(20, 100) });
const goneQuery = z.object({
  ids: z
    .string()
    .default("")
    .transform((v) => v.split(",").filter((id) => ID_RE.test(id)))
    .refine((ids) => ids.length <= 500, "at most 500 ids"),
});
/** `kbps` asks for a lower-bitrate AAC copy (transcode.ts); any positive integer, snapped to 96 / 160 / 256. */
const streamQuery = z.object({ kbps: z.coerce.number().int().min(1).max(100_000).optional(), stereo: z.enum(["1"]).optional() });
const artQuery = z.object({ size: z.coerce.number().int().min(16).max(4096).optional() });

/** Validates query params (empty values count as absent); 400 with the first issue on failure. */
function query<S extends z.ZodType>(c: Context, schema: S): z.output<S> {
  const raw = Object.fromEntries(Object.entries(c.req.query()).filter(([, v]) => v !== ""));
  const r = schema.safeParse(raw);
  if (!r.success) {
    const issue = r.error.issues[0];
    fail(400, `invalid query parameter ${issue?.path.join(".") || ""}: ${issue?.message ?? "invalid"}`.trim());
  }
  return r.data as z.output<S>;
}

function param(c: Context): string {
  const id = c.req.param("id") ?? "";
  if (!ID_RE.test(id)) fail(404, "not found");
  return id;
}

const digest = (s: string) => createHash("sha256").update(s).digest();

/** Bearer-token guard for writes. Fails closed: with no token configured, writes need `ALLOW_OPEN_WRITES=1`. */
function adminOnly(token: string | null, allowOpen: boolean): MiddlewareHandler {
  const expected = token ? digest(token) : null;
  return async (c, next) => {
    if (expected) {
      const m = /^Bearer\s+(.+)$/i.exec(c.req.header("authorization") ?? "");
      if (!m || !timingSafeEqual(digest(m[1]!.trim()), expected)) {
        c.header("WWW-Authenticate", 'Bearer realm="blednify"');
        fail(401, "unauthorized");
      }
    } else if (!allowOpen) {
      fail(403, "writes are disabled: set ADMIN_TOKEN on the server (or ALLOW_OPEN_WRITES=1 on a trusted LAN)");
    }
    await next();
  };
}

/**
 * True when `credential` is one of the accepted tokens (given as digests). Digests are compared in constant time, and
 * every one is compared, so the time taken doesn't say which listener matched or how far down the list it was.
 */
function matchesAny(credential: string, expected: readonly Buffer[]): boolean {
  const d = digest(credential);
  let ok = false;
  for (const e of expected) ok = timingSafeEqual(d, e) || ok;
  return ok;
}

/** True when the request carries one of the tokens as a bearer header. */
function bearerMatches(c: Context, expected: readonly Buffer[]): boolean {
  const m = /^Bearer\s+(.+)$/i.exec(c.req.header("authorization") ?? "");
  return !!m && matchesAny(m[1]!.trim(), expected);
}

/**
 * Cookie that carries the listen token for the web app: `<audio>` and `<img>` cannot send an Authorization
 * header, so the browser presents the token as an HttpOnly cookie instead (set by POST /api/session).
 */
export const LISTEN_COOKIE = "blednify_listen";

/** True when the request carries a listen token (LISTEN_TOKEN or any of LISTEN_TOKENS) as a bearer header or as the web app's cookie. */
function listenMatches(c: Context, expected: readonly Buffer[]): boolean {
  if (bearerMatches(c, expected)) return true;
  const cookie = getCookie(c, LISTEN_COOKIE);
  return !!cookie && matchesAny(cookie, expected);
}

/** Behind Cloudflare / a reverse proxy the request reaches us as http; trust the forwarded scheme. */
const isHttps = (c: Context) => (c.req.header("x-forwarded-proto") ?? new URL(c.req.url).protocol.replace(":", "")) === "https";

/** Minimum time between album/artist rebuilds while songs are deleted one by one. */
const DELETE_REBUILD_MS = 2_000;

/** Keeps the connection open for long-running admin requests (Bun's default idle timeout is 10s). */
function noIdleTimeout(c: Context): void {
  const server = c.env as { timeout?: (req: Request, seconds: number) => void } | undefined;
  server?.timeout?.(c.req.raw, 0);
}

/** Maps filesystem failures during an upload to an honest status (never "bad audio file"). */
function storageError(err: unknown): { status: 500 | 507; error: string } | null {
  const code = (err as NodeJS.ErrnoException | null)?.code;
  if (!code) return null;
  if (code === "ENOSPC" || code === "EDQUOT") return { status: 507, error: `server storage is full (${code})` };
  if (code === "EACCES" || code === "EPERM" || code === "EROFS")
    return { status: 500, error: `server cannot write to its music folder (${code}); check MUSIC_DIR permissions` };
  return { status: 500, error: `server could not store the upload (${code})` };
}

export const roomsFor = (ctx: AppContext) => createRooms((id) => ctx.lib.trackRow(id)?.duration_ms);

export function createApp(ctx: AppContext, rooms = roomsFor(ctx)): Hono {
  const { config, lib, scanner, art, lyrics, claims, importer, transcoder } = ctx;
  const app = new Hono();
  const admin = adminOnly(config.adminToken, config.allowOpenWrites);
  const authLimiter = new AuthLimiter();
  const uploadsDir = join(config.musicDir, "uploads");
  let deleteRebuild: ReturnType<typeof setTimeout> | null = null;

  if (config.logRequests) {
    app.use(async (c, next) => {
      const t = performance.now();
      await next();
      if ((c.req.path === "/api/health" || c.req.path === "/api/now-playing") && c.res.status < 400) return;
      console.log(`${c.req.method} ${c.req.path} ${c.res.status} ${Math.round(performance.now() - t)}ms`);
    });
  }
  app.use("/api/cast/*", async (c, next) => {
    if (c.req.method === "OPTIONS" && c.req.header("Access-Control-Request-Private-Network") === "true") {
      c.header("Access-Control-Allow-Private-Network", "true");
    }
    await next();
  });
  app.use(
    cors({
      origin: "*",
      allowMethods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowHeaders: ["Authorization", "Content-Type", "X-Library-Key", "X-Status-Key", "Range", "If-None-Match", "If-Range"],
      exposeHeaders: ["Content-Length", "Content-Range", "Accept-Ranges", "ETag", "X-Stream-Quality"],
      maxAge: 86400,
    }),
  );
  app.use(compress({ contentTypeFilter: /^application\/json/ }));

  // Token guessing: a client that presented too many distinct wrong tokens waits (see auth-limit.ts).
  app.use("/api/*", async (c, next) => {
    const bearer = /^Bearer\s+(.+)$/i.exec(c.req.header("authorization") ?? "")?.[1]?.trim();
    const credential = bearer || getCookie(c, LISTEN_COOKIE);
    if (!credential) return next();
    const server = c.env as { requestIP?: (req: Request) => { address: string } | null } | undefined;
    const client = clientKey(c.req.raw.headers, server?.requestIP?.(c.req.raw)?.address, config.trustedProxies);
    const wait = authLimiter.retryAfterMs(client);
    if (wait > 0) {
      c.header("Retry-After", String(Math.ceil(wait / 1000)));
      return c.json({ error: "too many wrong tokens; try again later" }, 429);
    }
    await next();
    if (c.res.status === 401) authLimiter.fail(client, credential);
  });

  app.onError((err, c) => {
    if (err instanceof HTTPException) return c.json({ error: err.message || "error" }, err.status);
    if (err instanceof LibraryError) return c.json({ error: err.message }, err.status);
    console.error(`[error] ${c.req.method} ${c.req.path}:`, err);
    return c.json({ error: "internal server error" }, 500);
  });
  app.notFound((c) => c.json({ error: "not found" }, 404));

  // ---------- address at home (home.ts) ----------

  // Both answers carry no credential and need none.
  const id = instanceId(ctx.db);
  const key = homeKey(ctx.db);
  const challengeLimiter = new AuthLimiter(CHALLENGES_PER_MINUTE, 60_000);
  app.get("/.well-known/blednify-instance", (c) => {
    c.header("Cache-Control", "no-store");
    return c.json({ instanceId: id });
  });
  app.get("/.well-known/blednify-home", (c) => {
    c.header("Cache-Control", "no-store");
    const nonce = c.req.query("nonce") ?? "";
    const host = c.req.header("host") ?? "";
    if (!NONCE_RE.test(nonce) || !host || host.length > 255) return c.json({ error: "invalid challenge" }, 400);
    const server = c.env as { requestIP?: (req: Request) => { address: string } | null } | undefined;
    const socket = server?.requestIP?.(c.req.raw)?.address;
    const client = clientKey(c.req.raw.headers, socket, config.trustedProxies);
    const wait = challengeLimiter.retryAfterMs(client);
    if (wait > 0) {
      c.header("Retry-After", String(Math.ceil(wait / 1000)));
      return c.json({ error: "too many challenges; try again later" }, 429);
    }
    challengeLimiter.fail(client, nonce);
    if (!isLanCaller(c.req.raw.headers, socket)) return c.json({ error: "only answered on a private network" }, 403);
    return c.json({ proof: homeProof(key, nonce, host) });
  });

  // Health is the only library API endpoint that answers without the listen token: it tells the app whether a token is
  // needed, and only reveals the track count to a caller that presents a valid token.
  // Every token that grants reads: LISTEN_TOKEN and each of LISTEN_TOKENS (the names are labels, see config.ts).
  const listenTokens = [config.listenToken, ...config.listenTokens.map((l) => l.token)].filter((t): t is string => !!t);
  const listenDigest = listenTokens.length ? listenTokens.map(digest) : null;
  const immutableCache = listenDigest ? IMMUTABLE_PRIVATE : IMMUTABLE;
  const artCache = listenDigest ? ART_CACHE_PRIVATE : ART_CACHE;

  app.get("/api/health", (c) => {
    const base = { ok: true, name: "blednify", version: VERSION, roomsVersion: ROOMS_VERSION };
    if (!listenDigest) return c.json({ ...base, authRequired: false, trackCount: lib.trackCount() });
    const hasBearer = /^Bearer\s+/i.test(c.req.header("authorization") ?? "");
    if (hasBearer && !bearerMatches(c, listenDigest)) {
      c.header("WWW-Authenticate", 'Bearer realm="blednify"');
      fail(401, "wrong access token");
    }
    if (!listenMatches(c, listenDigest)) return c.json({ ...base, authRequired: true });
    return c.json({ ...base, authRequired: true, trackCount: lib.trackCount() });
  });

  app.post("/api/rooms/ticket", (c) => {
    if (listenDigest && !listenMatches(c, listenDigest)) return fail(401, "unauthorized");
    const ticket = rooms.issueTicket();
    if (!ticket) return c.json({ error: "too many room tickets" }, 429);
    c.header("Cache-Control", "no-store");
    return c.json({ ticket });
  });

  app.get("/api/rooms/socket", (c) => {
    const req = c.req.raw;
    const protocols = (req.headers.get("sec-websocket-protocol") ?? "").split(",").map((p) => p.trim());
    const ticket = protocols.find((p) => p.startsWith("ticket."));
    if (req.headers.get("upgrade")?.toLowerCase() !== "websocket" || !protocols.includes("blednify-rooms-v1"))
      return fail(400, "room WebSocket required");
    if (ticket) {
      if (!rooms.consumeTicket(ticket.slice(7))) return fail(401, "invalid room ticket");
    } else {
      if (listenDigest && !listenMatches(c, listenDigest)) return fail(401, "unauthorized");
      const origin = req.headers.get("origin");
      const host = req.headers.get("host") ?? new URL(req.url).host;
      if (origin && ![`https://${host}`, `http://${host}`].includes(origin)) return fail(403, "room ticket required");
    }
    const now = Date.now();
    const server = c.env as Server<RoomConnection> | undefined;
    if (!server?.upgrade?.(req, {
      data: { budget: 24, last: now, opened: now },
      headers: { "Sec-WebSocket-Protocol": "blednify-rooms-v1" },
    })) return fail(400, "WebSocket upgrade failed");
    return c.body(null, 204);
  });

  // Before the listen guard: reading takes the device's own status key instead of the token (now-playing.ts).
  app.route("/api/now-playing", nowPlayingRoutes(listenDigest ? (c) => listenMatches(c, listenDigest) : null, fail));

  const cast = castSigner();
  app.post("/api/cast-url", bodyLimit({ maxSize: 1024 }), async (c) => {
    if (listenDigest && !listenMatches(c, listenDigest)) return fail(401, "unauthorized");
    const body = z.object({ id: z.string().regex(ID_RE) }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return fail(400, "invalid track id");
    const row = lib.trackRow(body.data.id) ?? fail(404, "track not found");
    const direct = castContentType(row.mime, row.codec, row.channels, row.sample_rate, row.bit_depth);
    if (!direct && !transcoder) return fail(415, "Cast requires server audio conversion for this song");
    const { expires, sig } = cast.issue(row.id);
    const path = `/api/cast/${row.id}`;
    const grant = `expires=${expires}&sig=${sig}`;
    c.header("Cache-Control", "no-store");
    return c.json({
      stream: `${path}/stream?${grant}`,
      artwork: row.has_art ? `${path}/artwork?${grant}` : null,
      contentType: direct ?? "audio/mp4",
      expires,
    });
  });

  // These routes are registered before the listen gate and authorize only a signed song.
  app.get("/api/cast/:id/:asset", async (c) => {
    const id = param(c);
    const asset = c.req.param("asset");
    if (asset !== "stream" && asset !== "artwork") return fail(404, "unknown Cast asset");
    if (!cast.accepts(id, c.req.query("expires") ?? "", c.req.query("sig") ?? "")) {
      return fail(401, "invalid or expired Cast URL");
    }
    const row = lib.trackRow(id) ?? fail(404, "track not found");
    let path = join(config.musicDir, row.path);
    let contentType = castContentType(row.mime, row.codec, row.channels, row.sample_rate, row.bit_depth);
    if (asset === "artwork") {
      if (!row.has_art || !(await Bun.file(path).exists())) return fail(404, "no artwork");
      const file = await art.get(id, path, 512) ?? fail(404, "no artwork");
      path = file.path;
      contentType = file.mime;
    } else if (!contentType) {
      noIdleTimeout(c);
      const out = await transcoder?.get(id, path, 256, row.sample_rate, c.req.raw.signal, true);
      if (!out) return c.json({ error: "Cast audio conversion unavailable" }, 503);
      path = out;
      contentType = "audio/mp4";
    }
    return await serveFile(c.req.raw, {
      path, contentType, cacheControl: "private, no-store", etagKey: `cast-${asset}-${id}`,
    }) ?? fail(404, "Cast asset missing");
  });

  // Library reads require the listen token when one is configured. Writes are guarded by ADMIN_TOKEN
  // instead (one Authorization header can carry only one token), and they fail closed without it.
  if (listenDigest) {
    app.use("/api/*", async (c, next) => {
      if ((c.req.method === "GET" || c.req.method === "HEAD") && !listenMatches(c, listenDigest)) {
        c.header("WWW-Authenticate", 'Bearer realm="blednify"');
        fail(401, "unauthorized");
      }
      await next();
    });
  }

  // A read like the others: the listen token, or open on an open server.
  app.get("/api/home-key", (c) => {
    c.header("Cache-Control", "no-store");
    return c.json({ key });
  });

  // ---------- user library backup ----------
  // User data, not catalog writes: ADMIN_TOKEN / ALLOW_OPEN_WRITES do not apply; the listen token does.
  if (!config.libraryBackups) app.all("/api/library", () => fail(403, "library backups are turned off on this server"));
  else app.route("/api/library", userLibraryRoutes(ctx.db, listenDigest ? (c) => listenMatches(c, listenDigest) : null, fail));

  // ---------- web session ----------

  // The web app trades the listen token (bearer) for an HttpOnly cookie so media elements can authenticate.
  app.post("/api/session", (c) => {
    if (!listenDigest) return c.body(null, 204);
    if (!bearerMatches(c, listenDigest)) {
      c.header("WWW-Authenticate", 'Bearer realm="blednify"');
      fail(401, "wrong access token");
    }
    const token = /^Bearer\s+(.+)$/i.exec(c.req.header("authorization") ?? "")![1]!.trim();
    setCookie(c, LISTEN_COOKIE, token, {
      path: "/api",
      httpOnly: true,
      secure: isHttps(c),
      sameSite: "Strict",
      maxAge: 400 * 24 * 3600,
    });
    return c.body(null, 204);
  });
  app.delete("/api/session", (c) => {
    deleteCookie(c, LISTEN_COOKIE, { path: "/api", secure: isHttps(c) });
    return c.body(null, 204);
  });

  // ---------- tracks ----------

  app.get("/api/folders", (c) => c.json(lib.listFolders(query(c, folderQuery))));
  app.get("/api/tracks", (c) => c.json(lib.listTracks(query(c, tracksQuery))));

  // Which of the given ids were deleted from this server, so the app can drop them from likes/playlists/recents.
  app.get("/api/tracks/gone", (c) => {
    const { ids } = query(c, goneQuery);
    const unique = [...new Set(ids)];
    // `moved`: files a rescan found under a new path; apps rewrite their copies to the new id instead of dropping them.
    return c.json({ gone: lib.goneIds(unique), moved: Object.fromEntries(lib.movedIds(unique)) });
  });

  // Current info of tracks the app keeps copies of (likes, playlists), so admin edits and artist merges reach
  // them. Unknown ids are left out.
  app.get("/api/tracks/lookup", (c) => {
    const { ids } = query(c, goneQuery);
    return c.json({ items: lib.tracksByIds([...new Set(ids)]) });
  });

  app.get("/api/tracks/:id", (c) => {
    const row = lib.trackRow(param(c));
    return row ? c.json(toTrack(row)) : fail(404, "track not found");
  });

  // Audio bytes with Range. `?kbps=96|160|256` serves a lower-bitrate AAC copy when the file is lossless or well above
  // that rate (made once with ffmpeg and cached, see transcode.ts); `X-Stream-Quality` says what came back:
  // `original; kbps=<n>` (n = 0 when unknown) or `aac-lc; kbps=<n>`.
  app.get("/api/tracks/:id/stream", async (c) => {
    const { kbps, stereo } = query(c, streamQuery);
    const row = lib.trackRow(param(c)) ?? fail(404, "track not found");
    const path = join(config.musicDir, row.path);
    const base = { path, contentType: row.mime, cacheControl: immutableCache, etagKey: row.id };
    const required = !!stereo || (row.channels ?? 0) > 2;
    const plan = kbps ? decide({ bitrate: row.bitrate, lossless: row.lossless === 1, size: row.size, durationMs: row.duration_ms, channels: row.channels, force: required }, kbps) : null;
    // Optional bitrate conversions can fall back to the original with a short cache lifetime.
    let cacheControl = immutableCache;
    if (plan?.transcode && transcoder) {
      noIdleTimeout(c); // a request may queue behind other conversions for longer than Bun's idle timeout
      const out = await transcoder.get(row.id, path, plan.kbps, row.sample_rate, c.req.raw.signal, required);
      if (out) {
        const res = await serveFile(c.req.raw, { path: out, contentType: "audio/mp4", cacheControl: immutableCache, etagKey: `${row.id}-${plan.kbps}` });
        if (res) {
          res.headers.set("X-Stream-Quality", `aac-lc; kbps=${plan.kbps}`);
          return res;
        }
      }
      cacheControl = FALLBACK_CACHE;
    }
    if (required && kbps) {
      if (!(await Bun.file(path).exists())) return fail(404, "audio file missing");
      c.header("Cache-Control", "no-store");
      return c.json({ error: "stereo conversion unavailable" }, 503);
    }
    const res = await serveFile(c.req.raw, { ...base, cacheControl });
    if (!res) return fail(404, "audio file missing");
    res.headers.set("X-Stream-Quality", `original; kbps=${row.bitrate ?? 0}`);
    return res;
  });

  app.get("/api/tracks/:id/artwork", async (c) => {
    const { size } = query(c, artQuery);
    const row = lib.trackRow(param(c)) ?? fail(404, "track not found");
    if (!row.has_art) fail(404, "no artwork");
    let file;
    try {
      file = await art.get(row.id, join(config.musicDir, row.path), size ?? null);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") fail(404, "audio file missing");
      throw err;
    }
    if (!file) return fail(404, "no artwork");
    const res = await serveFile(c.req.raw, {
      path: file.path,
      contentType: file.mime,
      cacheControl: artCache,
      // Keyed on the cached file, so sizes that share a bucket share a tag (and the client's cache entry).
      etagKey: basename(file.path),
    });
    return res ?? fail(404, "no artwork");
  });

  app.get("/api/tracks/:id/lyrics", async (c) => {
    const row = lib.trackRow(param(c)) ?? fail(404, "track not found");
    // Revalidated every time (a 304 when unchanged), so a .lrc added on the server, or lyrics found after a miss,
    // reach the phone on its next look instead of up to an hour later.
    // Let an opted-in client try its local index before the server consults LRCLIB.
    const localOnly = c.req.query("local") === "1";
    const result = await lyrics.get(row, join(config.musicDir, row.path), localOnly);
    const body = JSON.stringify(localOnly ? { ...result, onlineAllowed: config.lyricsOnline } : result);
    const etag = `"ly-${Bun.hash(body).toString(36)}"`;
    c.header("Cache-Control", listenDigest ? "private, no-cache" : "public, no-cache");
    c.header("ETag", etag);
    const inm = c.req.header("if-none-match");
    if (inm && inm.split(",").some((t) => t.trim().replace(/^W\//, "") === etag)) return c.body(null, 304);
    return c.body(body, 200, { "Content-Type": "application/json" });
  });

  // Lets the app verify an admin token and learn the upload limit. POST, like every other admin route, so a
  // listen token (which travels in the same Authorization header) is never needed alongside it.
  app.post("/api/admin/check", admin, async (c) =>
    c.json({
      ok: true,
      maxUploadBytes: config.maxUploadBytes,
      formats: ["mp3", "flac", "m4a", "aac", "ogg", "opus", "wav"],
      imports: await importer.isAvailable(),
      // Songs the last scan kept although their files are missing (unmounted drive?); the app offers to review.
      held: scanner.held,
      heldFolders: scanner.heldFolders,
      heldWithCopy: scanner.heldWithCopy,
    }),
  );

  app.post(
    "/api/tracks",
    admin,
    bodyLimit({
      maxSize: config.maxUploadBytes,
      onError: () => fail(413, `upload exceeds ${Math.round(config.maxUploadBytes / 1048576)} MB`),
    }),
    async (c) => {
      noIdleTimeout(c);
      if (!c.req.header("content-type")?.toLowerCase().startsWith("multipart/form-data"))
        fail(415, "expected multipart/form-data");
      const form = (await c.req.raw.formData().catch(() => null)) ?? fail(400, "malformed multipart body");
      const files = form.getAll("file").flatMap((v) => (typeof v === "string" ? [] : [v]));
      if (files.length === 0) fail(400, "multipart field 'file' is required");
      const unsupported = files.filter((f) => !audioMime(f.name));
      if (unsupported.length)
        fail(415, `unsupported file type: ${unsupported.map((f) => f.name).join(", ")} (mp3, flac, m4a, aac, ogg, opus, wav)`);

      // Written under dot-names (scans skip them) and moved into place only once every file validated.
      const items: { tmp: string; final: string }[] = [];
      try {
        await mkdir(uploadsDir, { recursive: true });
        for (const f of files) {
          const final = claims.claim("uploads", sanitizeFileName(f.name));
          const tmp = join(uploadsDir, `.upload-${randomUUID()}${extname(final)}`);
          items.push({ tmp, final });
          await Bun.write(tmp, f);
        }
        return c.json({ items: await scanner.indexUploads(items) }, 201);
      } catch (err) {
        if (err instanceof HTTPException) throw err;
        if (err instanceof InvalidAudioError) return fail(422, `not a readable audio file: ${err.message}`);
        const storage = storageError(err);
        if (!storage) throw err;
        console.error(`[upload] ${storage.error}: ${(err as Error).message}`);
        return c.json({ error: storage.error }, storage.status);
      } finally {
        await Promise.all(items.map(({ tmp }) => rm(tmp, { force: true })));
        for (const { final } of items) claims.release(final);
      }
    },
  );

  app.delete("/api/tracks/:id", admin, async (c) => {
    const row = lib.trackRow(param(c)) ?? fail(404, "track not found");
    await rm(join(config.musicDir, row.path), { force: true });
    lib.deleteTracks([row.id]);
    // A rebuild takes ~1 s at 20k tracks: deleting songs one by one rebuilds at most every couple of seconds
    // (the first delete of a burst at once, the rest once the burst is over).
    lib.markAggregatesDirty();
    if (!lib.flushAggregates(DELETE_REBUILD_MS)) {
      deleteRebuild ??= setTimeout(() => {
        deleteRebuild = null;
        try {
          lib.flushAggregates();
        } catch (err) {
          console.error("[delete] album/artist rebuild failed:", err); // closed on shutdown; it flushes there
        }
      }, DELETE_REBUILD_MS);
      deleteRebuild.unref?.();
    }
    await art.invalidate(row.id);
    lyrics.forget(row.id);
    await transcoder?.forget(row.id);
    return c.body(null, 204);
  });

  // Server-side fix of a track's info; the file keeps its tags. null / "" restores a field from the tags.
  const editField = z.string().max(500).nullable().optional();
  const editBody = z.object({ title: editField, artist: editField, album: editField });
  app.patch("/api/tracks/:id", admin, async (c) => {
    const id = param(c);
    const body = editBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) fail(400, "expected JSON { title?, artist?, album? }");
    const track = lib.editTrack(id, body.data!);
    lyrics.forget(id);
    return c.json(track);
  });

  // A rescan that would remove many songs at once (an unmounted drive or folder) holds them and reports `held`;
  // repeating it with ?confirmRemove=<held> removes them.
  const rescanQuery = z.object({ confirmRemove: z.coerce.number().int().min(0).default(0) });
  app.post("/api/rescan", admin, async (c) => {
    noIdleTimeout(c);
    const { confirmRemove } = query(c, rescanQuery);
    return c.json(await scanner.scan(confirmRemove));
  });

  // ---------- playlist imports ----------
  // Starting/cancelling needs the admin token; reading a job's progress is a normal (listen-token) read, so the
  // app can poll it and load its cover like any other image.

  const importBody = z.object({
    url: z.string().trim().min(1).max(2000),
    // Shown as the artist / album of every imported song (e.g. a fan's SoundCloud uploads of one artist).
    artist: z.string().trim().max(300).nullish(),
    album: z.string().trim().max(300).nullish(),
  });

  app.post("/api/imports", admin, async (c) => {
    const body = importBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) fail(400, "expected JSON { url, artist?, album? }");
    if (!(await importer.isAvailable())) fail(422, "imports are unavailable: the server needs yt-dlp and ffmpeg");
    try {
      const { url, artist, album } = body.data!;
      return c.json(await importer.start(url, { artist: artist || null, album: album || null }), 202);
    } catch (err) {
      if (err instanceof LinkError) fail(422, err.message);
      throw err;
    }
  });
  app.get("/api/imports", (c) => c.json({ items: importer.list() }));
  app.get("/api/imports/:id", (c) => c.json(importer.get(param(c)) ?? fail(404, "import not found")));
  app.get("/api/imports/:id/cover", async (c) => {
    const path = importer.coverPath(param(c)) ?? fail(404, "no cover");
    const res = await serveFile(c.req.raw, { path, contentType: "image/jpeg", cacheControl: artCache, etagKey: `import-${c.req.param("id")}` });
    return res ?? fail(404, "no cover");
  });
  app.post("/api/imports/:id/cancel", admin, (c) => c.json(importer.cancel(param(c)) ?? fail(404, "import not found")));
  app.post("/api/imports/:id/retry", admin, (c) => c.json(importer.retry(param(c)) ?? fail(404, "import not found")));
  app.delete("/api/imports/:id", admin, async (c) => ((await importer.remove(param(c))) ? c.body(null, 204) : fail(404, "import not found")));

  // ---------- albums / artists / search ----------

  app.get("/api/albums", (c) => c.json(lib.listAlbums(query(c, pageQuery))));
  app.get("/api/albums/:id", (c) => c.json(lib.getAlbum(param(c)) ?? fail(404, "album not found")));
  app.get("/api/artists", (c) => c.json(lib.listArtists(query(c, pageQuery))));
  app.get("/api/artists/:id", (c) => c.json(lib.getArtist(param(c)) ?? fail(404, "artist not found")));
  // ---------- artist merges (admin) ----------
  // POST like every admin route, so the admin token alone authorises them (see /api/admin/check).

  const idList = z.array(z.string().regex(ID_RE)).min(2).max(20);
  const nameBody = z.object({ name: z.string().trim().min(1).max(300) });
  const parseBody = async <S extends z.ZodType>(c: Context, schema: S, shape: string): Promise<z.output<S>> => {
    const r = schema.safeParse(await c.req.json().catch(() => null));
    if (!r.success) fail(400, `expected JSON ${shape}`);
    return r.data as z.output<S>;
  };

  app.post("/api/admin/artists/suggestions", admin, (c) => c.json({ items: lib.mergeSuggestions() }));
  app.post("/api/admin/artists/suggestions/dismiss", admin, async (c) => {
    const { ids } = await parseBody(c, z.object({ ids: idList.length(2) }), "{ ids: [a, b] }");
    lib.dismissSuggestion(ids[0]!, ids[1]!);
    return c.body(null, 204);
  });
  app.post("/api/admin/artists/merge", admin, async (c) => {
    const { ids, name } = await parseBody(c, z.object({ ids: idList, name: z.string().trim().min(1).max(300) }), "{ ids, name }");
    return c.json(lib.mergeArtists(ids, name));
  });
  app.post("/api/admin/artists/:id/rename", admin, async (c) => {
    const id = param(c);
    const { name } = await parseBody(c, nameBody, "{ name }");
    return c.json(lib.renameArtist(id, name));
  });
  app.post("/api/admin/artists/:id/unmerge", admin, (c) => c.json(lib.unmergeArtist(param(c))));

  app.get("/api/search", (c) => {
    const { q, limit } = query(c, searchQuery);
    return c.json(lib.search(q, limit));
  });

  // ---------- web app ----------

  if (config.webDir) {
    const webDir = config.webDir;
    app.on(["GET", "HEAD"], "*", async (c, next) => {
      if (c.req.path === "/api" || c.req.path.startsWith("/api/")) return next();
      return (await serveWeb(c.req.raw, webDir)) ?? next();
    });
  }

  return app;
}
