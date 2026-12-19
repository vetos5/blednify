// The Jellyfin favourites round: likes ⇄ favourites merged three ways (core/jellyfin-plan.ts, core/star-merge.ts).
import { describe, expect, test } from 'bun:test';

import { favouriteRound, type FavouriteIo } from '../src/core/jellyfin-plan';
import { JellyfinError } from '../src/core/jellyfin-pure';
import { drainScrobbles, type Scrobble } from '../src/core/subsonic-queue';

const ID = (n: number) => n.toString(16).padStart(32, '0');

/** A fake Jellyfin favourites set and phone, with the calls recorded. */
function world(opts: { server?: number[]; local?: Record<string, number>; base?: { ids: string[]; since: number } | null; known?: number[]; unliked?: number[]; fail?: (id: string, on: boolean) => Error | null }) {
  const server = new Set((opts.server ?? []).map(ID));
  const known = new Set((opts.known ?? [...(opts.server ?? []), 1, 2, 3, 4, 5, 6]).map(ID));
  const local = new Map(Object.entries(opts.local ?? {}));
  const calls: string[] = [];
  const applied: { add: string[]; remove: string[] } = { add: [], remove: [] };
  let written: { s: string; ids: string[]; since: number } | null = null;
  const io: FavouriteIo = {
    server: 'https://jf|demo',
    list: async () => [...server].map((id) => ({ Id: id })),
    set: async (id, on) => {
      calls.push(`${on ? 'fav' : 'unfav'} ${id}`);
      const err = opts.fail?.(id, on);
      if (err) throw err;
      if (!known.has(id)) throw new JellyfinError('Not found', 404);
      if (on) server.add(id);
      else server.delete(id);
    },
    localLikes: async () => local,
    unliked: async () => new Set((opts.unliked ?? []).map(ID)),
    readBase: () => (opts.base ? { ids: new Set(opts.base.ids), since: opts.base.since } : null),
    apply: async (add, remove) => {
      applied.add = add.map((a) => a.item.Id);
      applied.remove = remove;
      for (const a of add) local.set(a.item.Id, a.at);
      for (const id of remove) local.delete(id);
    },
    writeBase: (b) => {
      written = b;
    },
    now: () => 10_000,
  };
  return { io, server, local, calls, applied, written: () => written };
}

describe('favourite round', () => {
  test('first sync: the server\'s favourites are liked here, local likes are offered to the server, nothing is removed', async () => {
    const w = world({ server: [1, 2], local: { [ID(3)]: 5 } });
    await favouriteRound(w.io);
    expect(w.applied.add.sort()).toEqual([ID(1), ID(2)]);
    expect(w.applied.remove).toEqual([]);
    expect(w.calls).toEqual([`fav ${ID(3)}`]);
    expect(w.written()).toEqual({ s: 'https://jf|demo', ids: [ID(1), ID(2), ID(3)].sort(), since: 10_000 });
  });

  test('later sync: removed on one side is removed on the other, added on one side is added on the other', async () => {
    // base: 1,2,3 agreed at t=100. Since then: 1 un-favourited on the server, 2 unliked on the phone, 4 favourited on the server, 5 liked on the phone.
    const w = world({ server: [2, 3, 4], local: { [ID(1)]: 50, [ID(3)]: 50, [ID(5)]: 500 }, base: { ids: [ID(1), ID(2), ID(3)], since: 100 }, unliked: [2] });
    await favouriteRound(w.io);
    expect(w.applied.add).toEqual([ID(4)]); // favourited on the server → liked here
    expect(w.applied.remove).toEqual([ID(1)]); // gone from the server's favourites → unliked here
    expect(w.calls.sort()).toEqual([`fav ${ID(5)}`, `unfav ${ID(2)}`].sort());
    const next = w.written()!;
    expect(new Set(next.ids)).toEqual(new Set([ID(3), ID(4), ID(5)]));
    expect(next.since).toBe(100); // the baseline keeps when syncing began
  });

  test('an id the server refuses is not agreed: kept as a local like on a first sync, unliked when it was gone later', async () => {
    const first = world({ server: [], local: { [ID(9)]: 5 }, known: [1] });
    await favouriteRound(first.io);
    expect(first.calls).toEqual([`fav ${ID(9)}`]);
    expect(first.applied.remove).toEqual([]);
    expect(first.written()!.ids).toEqual([]);

    const later = world({ server: [], local: { [ID(9)]: 500 }, known: [1], base: { ids: [], since: 100 } });
    await favouriteRound(later.io);
    expect(later.applied.remove).toEqual([ID(9)]);
  });

  test('likes from another server (not Jellyfin-shaped ids) are never offered to this one', async () => {
    const w = world({ server: [], local: { ea206178636729ac: 5, '2bVSxsGkYh9JbnVnhBjDMk': 5, [ID(1)]: 5 } });
    await favouriteRound(w.io);
    expect(w.calls).toEqual([`fav ${ID(1)}`]);
  });

  test('a server that cannot be reached fails the round before the phone changes', async () => {
    const w = world({ server: [], local: { [ID(1)]: 5 }, fail: () => new JellyfinError('The Jellyfin server had a problem (HTTP 503)', 503) });
    await expect(favouriteRound(w.io)).rejects.toThrow('503');
    expect(w.applied).toEqual({ add: [], remove: [] });
    expect(w.written()).toBeNull();
  });

  test('a like that is merely missing here (cleared database, saved baseline) gets its favourite back, never removed', async () => {
    // base: 1,2 agreed; the phone's likes are gone but no unlike was recorded for them.
    const w = world({ server: [1, 2], local: {}, base: { ids: [ID(1), ID(2)], since: 100 } });
    await favouriteRound(w.io);
    expect(w.calls).toEqual([]);
    expect(w.applied.add.sort()).toEqual([ID(1), ID(2)]);
    expect(w.server).toEqual(new Set([ID(1), ID(2)]));
  });

  test('a set that is already in sync does nothing', async () => {
    const w = world({ server: [1, 2], local: { [ID(1)]: 5, [ID(2)]: 5 }, base: { ids: [ID(1), ID(2)], since: 1 } });
    await favouriteRound(w.io);
    expect(w.calls).toEqual([]);
    expect(w.applied).toEqual({ add: [], remove: [] });
  });
});

describe('queued plays (the Subsonic queue, shared)', () => {
  test('plays go out oldest first with their time; the first one the server does not answer stays queued', async () => {
    let queue: Scrobble[] = [
      { s: 'jf|demo', id: ID(1), t: 1 },
      { s: 'other|x', id: ID(8), t: 2 },
      { s: 'jf|demo', id: ID(2), t: 3 },
      { s: 'jf|demo', id: ID(3), t: 4 },
    ];
    const sent: string[] = [];
    const done = await drainScrobbles('jf|demo', {
      read: () => queue,
      write: (q) => void (queue = q),
      send: async (p) => {
        if (p.id === ID(3)) throw new JellyfinError('The Jellyfin server had a problem (HTTP 503)', 503);
        sent.push(`${p.id}:${p.t}`);
      },
      refused: (e) => e instanceof JellyfinError && e.status === 404,
    });
    expect(done).toBe(2);
    expect(sent).toEqual([`${ID(1)}:1`, `${ID(2)}:3`]);
    expect(queue.map((p) => p.id)).toEqual([ID(8), ID(3)]);
  });
});
