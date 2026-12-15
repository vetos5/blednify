// The pure part of the Subsonic sync (core/subsonic-sync.ts): the scrobble queue, the saved star baseline and how a
// star round settles. No storage, network or native modules here, so it is unit-tested (test/subsonic-queue.test.ts).

/**
 * A play waiting to be scrobbled: server key (`<base>|<user>`), song id, and when it was played (ms). `d` is the song's
 * length in ms, which a Jellyfin report needs (a play is a stop at the end of the song); Subsonic plays have none.
 */
export type Scrobble = { s: string; id: string; t: number; d?: number };

/** The most plays kept while the server can't be reached (the oldest go first). */
export const MAX_QUEUE = 500;

/** The saved baseline of a star sync: the ids both sides agreed on, and when that sync started. */
export type StarBase = { s: string; ids: string[]; since: number };

/** The queue as stored (a JSON string); anything unreadable is an empty queue. */
export function parseScrobbleQueue(raw: string | null | undefined): Scrobble[] {
  try {
    const v = JSON.parse(raw ?? '[]') as unknown;
    return Array.isArray(v) ? (v as Scrobble[]) : [];
  } catch {
    return [];
  }
}

/** The queue as it is stored: capped to the newest MAX_QUEUE plays. */
export const serializeScrobbleQueue = (q: readonly Scrobble[]): string => JSON.stringify(q.slice(-MAX_QUEUE));

/** The saved baseline for `server`; a baseline of another server (or a damaged one) is no baseline. */
export function parseStarBase(raw: string | null | undefined, server: string): { ids: Set<string>; since: number } | null {
  try {
    const b = JSON.parse(raw ?? 'null') as StarBase | null;
    return b && b.s === server && Array.isArray(b.ids) ? { ids: new Set(b.ids), since: b.since } : null;
  } catch {
    return null;
  }
}

/** The queue without `sent` (by identity, or by the same server, song and time after a re-read). */
export const withoutScrobble = (q: readonly Scrobble[], sent: Scrobble): Scrobble[] =>
  q.filter((x) => x !== sent && !(x.s === sent.s && x.id === sent.id && x.t === sent.t));

export type DrainIo = {
  read(): Scrobble[];
  write(q: Scrobble[]): void;
  /** Resolves when the server took the play; rejects when it can't be reached or refused it. */
  send(s: Scrobble): Promise<void>;
  /** True when a rejection means the server answered and refused (retrying won't help); false when it didn't answer. */
  refused(e: unknown): boolean;
};

/**
 * Sends the queued plays of `server`, oldest first. Stops at the first play the server doesn't answer (it stays queued,
 * as do the plays of other servers); a play the server refused is dropped, since retrying it would block the rest.
 * The queue is re-read after every send, so plays queued meanwhile are kept. Returns how many plays left the queue.
 */
export async function drainScrobbles(server: string, io: DrainIo): Promise<number> {
  let done = 0;
  for (;;) {
    const next = io.read().find((x) => x.s === server);
    if (!next) return done;
    try {
      await io.send(next);
    } catch (e) {
      if (!io.refused(e)) return done;
    }
    io.write(withoutScrobble(io.read(), next));
    done++;
  }
}

/**
 * What both sides agree on after a star round. Starting from the server's current stars: a star that took is agreed
 * (read back, because Navidrome answers ok to an id it doesn't have); one that didn't take is on a first sync a
 * local-only like and on a later sync (`hadBase`) a song the server deleted, to be unliked here (`gone`). Unstarred ids
 * are no longer agreed.
 */
export function settleStars(
  serverNow: Iterable<string>,
  starred: readonly string[],
  readBack: ReadonlySet<string>,
  unstarred: readonly string[],
  hadBase: boolean,
): { agreed: Set<string>; gone: string[] } {
  const agreed = new Set(serverNow);
  const gone: string[] = [];
  for (const id of starred) {
    if (readBack.has(id)) agreed.add(id);
    else if (hadBase) gone.push(id);
  }
  for (const id of unstarred) agreed.delete(id);
  return { agreed, gone };
}
