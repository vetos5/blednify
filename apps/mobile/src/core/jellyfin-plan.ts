// The favourites round of the Jellyfin sync (core/jellyfin-sync.ts) with its storage and network passed in, so it is
// unit-tested (test/jellyfin-plan.test.ts): likes ⇄ favourites merged three ways against what both sides last agreed on.
import { isRefusal, jellyfinIds, type JfItem } from './jellyfin-pure';
import { mergeStars } from './star-merge';
import { settleStars, type StarBase } from './subsonic-queue';

export type FavouriteIo = {
  /** `<base>|<user>`: the baseline is only valid for the server and user it was made with. */
  server: string;
  /** Every favourite song on the server. */
  list(): Promise<JfItem[]>;
  /** Favourite or un-favourite a song. Rejects with a JellyfinError when the server refuses or can't be reached. */
  set(id: string, on: boolean): Promise<void>;
  /** The liked server songs of this phone: id → when liked. */
  localLikes(): Promise<Map<string, number>>;
  /** Songs this device recorded an unlike for (the only ones whose favourite it may remove, see mergeStars). */
  unliked(): Promise<Set<string>>;
  /** The saved baseline for this server, or null (first sync, or another server). */
  readBase(): { ids: Set<string>; since: number } | null;
  /** Likes `add` (with the time to record) and unlikes `remove` on this phone. */
  apply(add: { item: JfItem; at: number }[], remove: string[]): Promise<void>;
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
 * One round. Throws when the server can't be reached (nothing is half-applied then: the phone's side is only touched
 * after the server's writes went through). A favourite the server refuses (an id it doesn't have) is not an error: what took
 * is read back, as Navidrome's stars are (see settleStars).
 */
export async function favouriteRound(io: FavouriteIo, fanout = 4): Promise<void> {
  const startedAt = io.now();
  const favourites = await io.list();
  const byId = new Map(favourites.map((s) => [s.Id, s]));
  // Likes of songs from another server (their ids aren't Jellyfin's) are not this server's to hear about.
  const local = new Map([...(await io.localLikes())].filter(([id]) => jellyfinIds([id]).length));
  const base = io.readBase();
  const plan = mergeStars(new Set(byId.keys()), local, base, await io.unliked());

  let readBack = new Set<string>();
  if (plan.star.length) {
    await eachLimited(plan.star, fanout, async (id) => {
      try {
        await io.set(id, true);
      } catch (e) {
        if (!isRefusal(e)) throw e;
      }
    });
    readBack = new Set((await io.list()).map((s) => s.Id));
  }
  await eachLimited(plan.unstar, fanout, async (id) => {
    try {
      await io.set(id, false);
    } catch (e) {
      if (!isRefusal(e)) throw e;
    }
  });
  const { agreed, gone } = settleStars(byId.keys(), plan.star, readBack, plan.unstar, !!base);

  // Jellyfin doesn't say when a favourite was made: liked now.
  await io.apply(
    plan.like.map((id) => ({ item: byId.get(id)!, at: startedAt })),
    [...plan.unlike, ...gone],
  );
  io.writeBase({ s: io.server, ids: [...agreed], since: base?.since ?? startedAt });
}
