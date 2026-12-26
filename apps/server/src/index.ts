import { createApp, createContext, roomsFor, VERSION } from "./app";
import { DEFAULT_TRUSTED_PROXIES, refreshTrustedHosts } from "./auth-limit";
import { loadConfig } from "./config";
import { startPeriodicScan } from "./scan-schedule";

export { createApp, createContext } from "./app";

if (import.meta.main) {
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    console.error((err as Error).message);
    process.exit(1);
  }
  const listeners = (config.listenToken ? 1 : 0) + config.listenTokens.length;
  // Fail closed like writes do: an open library behind a tunnel is readable by anyone who finds the URL.
  if (!listeners && !config.allowOpenReads) {
    console.error(
      "LISTEN_TOKEN is not set: refusing to serve the library to anyone. Set LISTEN_TOKEN (or LISTEN_TOKENS for several listeners), or ALLOW_OPEN_READS=1 on a trusted LAN.",
    );
    process.exit(1);
  }
  // Tokens are the only thing between the internet and the library; guessing is slowed (auth-limit.ts), not stopped.
  for (const [name, token] of [
    ["LISTEN_TOKEN", config.listenToken],
    ...config.listenTokens.map((l) => [`LISTEN_TOKENS "${l.name}"`, l.token] as const),
    ["ADMIN_TOKEN", config.adminToken],
  ] as const)
    if (token && token.length < 16)
      console.warn(`${name} is only ${token.length} characters; use 16+ random characters (e.g. openssl rand -hex 16).`);
  // The bare default trusts any private peer's forwarded address: right behind a tunnel container, but a port published
  // on the LAN would let any device there rotate CF-Connecting-IP past the token-guess limit. Say so once.
  if (!process.env.TRUSTED_PROXIES?.trim())
    console.warn(
      `TRUSTED_PROXIES is not set: forwarded addresses are believed from any private address (${DEFAULT_TRUSTED_PROXIES}). If this port is reachable from your LAN, set TRUSTED_PROXIES=dns:<tunnel container> (docker-compose.yml does), or none.`,
    );
  // TRUSTED_PROXIES "dns:" names (the compose tunnel): resolved before the first request, then kept fresh per request.
  const trusted = config.trustedProxies;
  if (trusted.hosts.length) {
    await refreshTrustedHosts(trusted);
    const n = trusted.resolved.v4.size + trusted.resolved.v6.size;
    console.log(
      n
        ? `TRUSTED_PROXIES: ${trusted.hosts.join(", ")} → ${n} address${n === 1 ? "" : "es"}`
        : `TRUSTED_PROXIES: ${trusted.hosts.join(", ")} not resolvable (yet); forwarded addresses are ignored until it is`,
    );
  }
  const ctx = createContext(config);
  const rooms = roomsFor(ctx);
  const app = createApp(ctx, rooms);

  const server = Bun.serve({
    port: config.port,
    websocket: rooms.websocket,
    async fetch(req, server) {
      const response = await app.fetch(req, server);
      if (response.status === 204 && new URL(req.url).pathname === "/api/rooms/socket") return undefined;
      return response;
    },
    // Hard backstop only: the upload route's bodyLimit enforces MAX_UPLOAD_MB with a JSON 413.
    maxRequestBodySize: config.maxUploadBytes * 4,
    idleTimeout: 60,
  });

  console.log(
    `blednify-server ${VERSION} on http://${server.hostname}:${server.port}` +
      ` · music ${config.musicDir} · data ${config.dataDir}` +
      ` · reads ${
        listeners
          ? `require a listen token (${[...(config.listenToken ? ["LISTEN_TOKEN"] : []), ...config.listenTokens.map((l) => l.name)].join(", ")})`
          : "OPEN (ALLOW_OPEN_READS)"
      }` +
      ` · writes ${config.adminToken ? "require ADMIN_TOKEN" : config.allowOpenWrites ? "OPEN (ALLOW_OPEN_WRITES)" : "disabled (no ADMIN_TOKEN)"}` +
      ` · search ${ctx.db.fts ? "fts5" : "like"}` +
      ` · rescan ${config.scanIntervalMin ? `every ${config.scanIntervalMin} min` : "off"}`,
  );

  ctx.importer.boot();

  // Answer requests immediately; index in the background.
  setTimeout(() => ctx.scanner.scan().catch((err) => console.error("[scan] failed:", err)), 0);
  // Then every SCAN_INTERVAL_MIN minutes (default 10, 0 = off), so new files appear without a manual rescan.
  startPeriodicScan(ctx.scanner, config.scanIntervalMin);

  const shutdown = (signal: string) => {
    console.log(`${signal}: shutting down`);
    // Let in-flight requests finish, but don't let a long-lived audio stream hold shutdown hostage.
    setTimeout(() => process.exit(0), 5000).unref();
    void server.stop().finally(() => {
      ctx.importer.flush();
      ctx.lib.flushAggregates();
      ctx.db.sql.close();
      process.exit(0);
    });
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}
