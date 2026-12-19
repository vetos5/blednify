// The pure part of the Subsonic sync (core/subsonic-sync.ts): the scrobble queue, the saved star baseline and how a
// star round settles. No storage, network or native modules here, so it is unit-tested (test/subsonic-queue.test.ts,
// test/subsonic-stars.test.ts).
import { mergeStars } from './star-merge';
import { isSubsonicId, type SubSong } from './subsonic';

/** A play waiting to be scrobbled: server key (`<base>|<user>`), song id, and when it was played (ms). */
export type Scrobble = { s: string; id: string; t: number };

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

export type StarIo = {
  /** `<base>|<user>`: the baseline is only valid for the server and user it was made with. */
  server: string;
  /** Every starred song on the server. */
  list(): Promise<SubSong[]>;
  /** Star or unstar a song. Rejects when the server refuses (`refused`) or can't be reached. */
  set(id: string, on: boolean): Promise<void>;
  refused(e: unknown): boolean;
  /** The liked server songs of this phone that belong to this server and login: id → when liked. */
  localLikes(): Promise<Map<string, number>>;
  /** Songs this device recorded an unlike for (the only ones whose star it may remove, see mergeStars). */
  unliked(): Promise<Set<string>>;
  /** The saved baseline for this server, or null (first sync, or another server). */
  readBase(): { ids: Set<string>; since: number } | null;
  /** Likes `add` (with when they were starred) and unlikes `remove` on this phone. */
  apply(add: { song: SubSong; at: number }[], remove: string[]): Promise<void>;
  writeBase(b: StarBase): void;
  now(): number;
};

async function eachLimited<T>(items: readonly T[], limit: number, fn: (t: T) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) await fn(items[i++]!);
    }),
  );
}

/**
 * One round of the likes ⇄ stars sync. Throws when the server can't be reached (the phone's side is only touched after the
 * server's writes went through). The server's own stars are never removed unless this device recorded an unlike for the
 * song: on a first sync with a server (or the first after switching to it) there is no baseline, so the server's stars win
 * (they become likes here) and nothing is removed; a baseline with no unlike behind a missing like (a cleared database)
 * gets the like back instead. A star the server refuses (an id it doesn't have) is not an error: what took is read back
 * (Navidrome answers ok to an id it doesn't have, see settleStars).
 */
export async function starRound(io: StarIo, fanout = 4): Promise<void> {
  const startedAt = io.now();
  const starred = await io.list();
  const byId = new Map(starred.map((s) => [s.id, s]));
  // Likes of songs from another server (their ids aren't Subsonic's shape) are not this server's to hear about.
  const local = new Map([...(await io.localLikes())].filter(([id]) => isSubsonicId(id)));
  const base = io.readBase();
  const plan = mergeStars(new Set(byId.keys()), local, base, await io.unliked());

  const send = async (id: string, on: boolean) => {
    try {
      await io.set(id, on);
    } catch (e) {
      if (!io.refused(e)) throw e;
    }
  };
  let readBack = new Set<string>();
  if (plan.star.length) {
    await eachLimited(plan.star, fanout, (id) => send(id, true));
    readBack = new Set((await io.list()).map((s) => s.id));
  }
  await eachLimited(plan.unstar, fanout, (id) => send(id, false));
  const { agreed, gone } = settleStars(byId.keys(), plan.star, readBack, plan.unstar, !!base);

  await io.apply(
    plan.like.map((id) => {
      const song = byId.get(id)!;
      const at = song.starred ? Date.parse(song.starred) : NaN;
      return { song, at: Number.isFinite(at) ? at : startedAt };
    }),
    [...plan.unlike, ...gone],
  );
  io.writeBase({ s: io.server, ids: [...agreed], since: base?.since ?? startedAt });
}
