import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";

/**
 * What a device says it is playing, for a program on the same person's computer (tools/discord). In memory only: never
 * in the database or the log. The app makes a random status key and sends it with every update; whoever has the key can
 * read that one song and nothing else, so reading needs no listen token. Unknown keys answer like a paused device.
 */
const KEY_RE = /^[A-Za-z0-9_-]{32,64}$/;
export const NOW_PLAYING_LIMIT = 64;
/** A device that vanished (killed, offline) stops counting this long after its song should have ended. */
const GRACE_MS = 20_000;

const text = z.string().trim().min(1).max(300);
const putBody = z.object({
  title: text,
  artist: text,
  album: z.string().trim().max(300).default(""),
  durationMs: z.number().int().min(1).max(24 * 3600_000),
  positionMs: z.number().int().min(0),
});
type Playing = Omit<z.output<typeof putBody>, "positionMs"> & { startedAt: number };
type Fail = (status: 400 | 401 | 413, error: string) => never;

export function nowPlayingRoutes(listenOk: ((c: Context) => boolean) | null, fail: Fail, now: () => number = Date.now): Hono {
  const r = new Hono();
  const playing = new Map<string, Playing>();
  const over = (p: Playing) => now() > p.startedAt + p.durationMs + GRACE_MS;
  const keyOf = (c: Context): string => {
    const key = c.req.header("x-status-key") ?? "";
    if (!KEY_RE.test(key)) fail(400, "X-Status-Key must be 32-64 characters of A-Z a-z 0-9 _ -");
    return key;
  };
  const listener: Parameters<Hono["use"]>[1] = async (c, next) => {
    if (listenOk && !listenOk(c)) {
      c.header("WWW-Authenticate", 'Bearer realm="blednify"');
      fail(401, "unauthorized");
    }
    await next();
  };

  r.get("/", (c) => {
    c.header("Cache-Control", "no-store");
    const key = keyOf(c);
    const p = playing.get(key);
    if (!p || over(p)) return c.json({ playing: null });
    const { startedAt, ...song } = p;
    return c.json({ playing: { ...song, positionMs: Math.min(song.durationMs, now() - startedAt) } });
  });

  r.put("/", listener, bodyLimit({ maxSize: 8192, onError: () => fail(413, "too much text") }), async (c) => {
    const key = keyOf(c);
    const body = putBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return fail(400, "expected JSON { title, artist, album?, durationMs, positionMs }");
    for (const [k, p] of playing) if (over(p)) playing.delete(k);
    // Last in: the device heard from longest ago makes room.
    playing.delete(key);
    if (playing.size >= NOW_PLAYING_LIMIT) playing.delete(playing.keys().next().value!);
    const { positionMs, ...song } = body.data;
    playing.set(key, { ...song, startedAt: now() - Math.min(positionMs, song.durationMs) });
    return c.body(null, 204);
  });

  r.delete("/", listener, (c) => {
    playing.delete(keyOf(c));
    return c.body(null, 204);
  });

  return r;
}
