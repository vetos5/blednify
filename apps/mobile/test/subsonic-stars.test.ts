// Likes ⇄ Subsonic stars (core/subsonic-queue.ts starRound). The server's stars are the user's data on the server: a client
// that merely has no like for them (a fresh login, a switch of server, a switch back with the likes lost or stale) must never
// remove them. Only an unlike this device recorded does.
import { describe, expect, test } from 'bun:test';

import type { SubSong } from '../src/core/subsonic';
import { parseStarBase, starRound, type StarBase, type StarIo } from '../src/core/subsonic-queue';

const CODETTA = 'https://codetta.example.com|demo';
const NAVIDROME = 'https://nav.example.com|demo';
const KEROSENE = 's-S2Vyb3NlbmU';
const HEARTBEAT = 's-SGVhcnRiZWF0';
const NAV_A = 'Xk3vQ9mZpL2nR8tY5wB7cD';

/** A fake server (its starred songs), a phone (likes, recorded unlikes, saved baseline) and the calls made. */
function world(opts: { server: string; starred: string[]; likes?: Record<string, number>; unliked?: string[]; saved?: StarBase | null; known?: string[] }) {
  const stars = new Set(opts.starred);
  const known = new Set(opts.known ?? opts.starred);
  const likes = new Map(Object.entries(opts.likes ?? {}));
  const calls: string[] = [];
  let saved: StarBase | null = opts.saved ?? null;
  const io: StarIo = {
    server: opts.server,
    list: async () => [...stars].map((id) => ({ id }) as SubSong),
    set: async (id, on) => {
      calls.push(`${on ? 'star' : 'unstar'} ${id}`);
      if (!known.has(id)) return; // Navidrome answers ok to an id it doesn't have
      if (on) stars.add(id);
      else stars.delete(id);
    },
    refused: () => false,
    localLikes: async () => likes,
    unliked: async () => new Set(opts.unliked ?? []),
    readBase: () => parseStarBase(saved ? JSON.stringify(saved) : null, opts.server),
    apply: async (add, remove) => {
      for (const a of add) likes.set(a.song.id, a.at);
      for (const id of remove) likes.delete(id);
    },
    writeBase: (b) => {
      saved = b;
    },
    now: () => 10_000,
  };
  return { io, stars, likes, calls, saved: () => saved };
}

describe('a fresh login', () => {
  test('the server\'s stars win: they become likes here, nothing is unstarred (the incident: two liked Codetta songs lost their stars)', async () => {
    const w = world({ server: CODETTA, starred: [KEROSENE, HEARTBEAT] });
    await starRound(w.io);
    expect(w.calls).toEqual([]);
    expect([...w.stars].sort()).toEqual([HEARTBEAT, KEROSENE].sort());
    expect([...w.likes.keys()].sort()).toEqual([HEARTBEAT, KEROSENE].sort());
    expect(w.saved()).toMatchObject({ s: CODETTA, since: 10_000 });
  });

  test('even with an unlike on record and a leftover like-less phone', async () => {
    const w = world({ server: CODETTA, starred: [KEROSENE], unliked: [KEROSENE] });
    await starRound(w.io);
    expect(w.calls).toEqual([]);
    expect(w.stars.has(KEROSENE)).toBe(true);
  });

  test('a baseline the same browser kept for this server while its database was lost (web: localStorage stays, the library is empty)', async () => {
    const w = world({ server: CODETTA, starred: [KEROSENE, HEARTBEAT], saved: { s: CODETTA, ids: [KEROSENE, HEARTBEAT], since: 5 } });
    await starRound(w.io);
    expect(w.calls).toEqual([]);
    expect(w.stars.size).toBe(2);
    expect(w.likes.size).toBe(2); // the likes come back from the server
  });
});

describe('after a switch of server', () => {
  test('the baseline of the other server is no baseline: the first round with the new one removes nothing', async () => {
    // The phone synced with Navidrome before: its baseline and its likes are Navidrome's.
    const w = world({
      server: CODETTA,
      starred: [KEROSENE, HEARTBEAT],
      likes: { [NAV_A]: 50 },
      saved: { s: NAVIDROME, ids: [NAV_A], since: 5 },
    });
    await starRound(w.io);
    expect(w.calls.filter((c) => c.startsWith('unstar'))).toEqual([]);
    expect(w.stars.has(KEROSENE) && w.stars.has(HEARTBEAT)).toBe(true);
    expect(w.likes.has(KEROSENE) && w.likes.has(HEARTBEAT)).toBe(true);
    expect(w.saved()?.s).toBe(CODETTA);
  });

  test('the other login on the same address is another server too', async () => {
    const w = world({ server: 'https://codetta.example.com|alice', starred: [KEROSENE], saved: { s: CODETTA, ids: [KEROSENE], since: 5 } });
    await starRound(w.io);
    expect(w.calls).toEqual([]);
    expect(w.stars.has(KEROSENE)).toBe(true);
  });
});

describe('a switch back with stale local likes', () => {
  test('likes lost or stale while the baseline is kept never cost the server a star; the like returns', async () => {
    // Codetta was synced (baseline {K,H}); the phone then lost its likes for them (rows replaced, cleared, restored).
    const w = world({ server: CODETTA, starred: [KEROSENE, HEARTBEAT], likes: {}, saved: { s: CODETTA, ids: [KEROSENE, HEARTBEAT], since: 5 } });
    await starRound(w.io);
    expect(w.calls).toEqual([]);
    expect(w.stars.size).toBe(2);
    expect([...w.likes.keys()].sort()).toEqual([HEARTBEAT, KEROSENE].sort());
  });

  test('a real unlike made on this phone is still sent', async () => {
    const w = world({ server: CODETTA, starred: [KEROSENE, HEARTBEAT], likes: { [HEARTBEAT]: 1 }, unliked: [KEROSENE], saved: { s: CODETTA, ids: [KEROSENE, HEARTBEAT], since: 5 } });
    await starRound(w.io);
    expect(w.calls).toEqual([`unstar ${KEROSENE}`]);
    expect(w.stars.has(KEROSENE)).toBe(false);
    expect(w.stars.has(HEARTBEAT)).toBe(true);
    expect(w.saved()?.ids).toEqual([HEARTBEAT]);
  });

  test('a like made on this phone since the last round is starred; one starred on the server since is liked', async () => {
    const w = world({ server: CODETTA, starred: [KEROSENE], likes: { [KEROSENE]: 1, [HEARTBEAT]: 500 }, known: [KEROSENE, HEARTBEAT], saved: { s: CODETTA, ids: [KEROSENE], since: 100 } });
    await starRound(w.io);
    expect(w.calls).toEqual([`star ${HEARTBEAT}`]);
  });
});
