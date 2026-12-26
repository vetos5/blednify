/**
 * "Address at home": how a phone tells this server from an impostor on a plain-http LAN address.
 *
 * The phone fetches the home key once over its authenticated main connection (GET /api/home-key). On a home network it
 * then sends a random nonce without any credential and this server answers with an HMAC over the nonce and the Host it
 * was called by. The key is random and lives in the database: it is never derived from an access token, which could
 * be guessed offline from a recorded answer.
 */
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import type { Db } from "./db";
import { isTrusted, parseTrustedProxies } from "./auth-limit";

export const NONCE_RE = /^[0-9a-f]{32,64}$/;
/** Challenges a client may ask per minute. */
export const CHALLENGES_PER_MINUTE = 120;

function stored(db: Db, key: string, make: () => string): string {
  db.sql.run("INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)", [key, make()]);
  return db.sql.query<{ value: string }, [string]>("SELECT value FROM meta WHERE key = ?").get(key)!.value;
}

export const homeKey = (db: Db): string => stored(db, "home_key", () => randomBytes(32).toString("hex"));
export const instanceId = (db: Db): string => stored(db, "server_instance_id", () => randomUUID().replaceAll("-", ""));

export const homeProof = (key: string, nonce: string, host: string): string =>
  createHmac("sha256", Buffer.from(key, "hex")).update(`blednify-home-v1|${nonce}|${host}`).digest("hex");

const LAN = parseTrustedProxies("private 100.64.0.0/10 169.254.0.0/16 fe80::/10");

/**
 * Whether the caller is on a private network: the socket peer, and every address a proxy says it forwards for. An
 * impostor elsewhere could otherwise pass the phone's nonce on to this server's public address and replay the answer.
 * Extra headers a caller adds can only get it refused.
 */
export function isLanCaller(headers: Headers, socketAddress: string | undefined): boolean {
  const forwarded = [headers.get("cf-connecting-ip"), ...(headers.get("x-forwarded-for")?.split(",") ?? [])];
  return [socketAddress, ...forwarded.filter((a) => a !== null && a !== undefined)].every((a) => isTrusted(LAN, a?.trim()));
}
