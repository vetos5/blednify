export type StarPlan = { star: string[]; unstar: string[]; like: string[]; unlike: string[] };

/**
 * Three-way merge of the server's starred songs and the app's liked server songs, against `base`: the songs both
 * sides agreed on after the last sync, and when that sync started.
 * - A song on one side only that is in `base` was removed on the other side: remove it here too. The one exception is
 *   the server's stars: they are only removed for a song this device recorded an unlike for (`unliked`), never because a
 *   like is merely missing here. A like can be missing without the user having unliked it (a database that was cleared or
 *   restored while the saved baseline stayed, the likes of another login) and the server's data must survive that.
 * - Otherwise it was added on its side: add it on the other. Local likes older than `base.since` are skipped: they
 *   were made on another server (or before syncing began) and their ids may mean nothing here.
 * With no `base` (first sync with this server, or the first after a switch) nothing is removed: the server's stars are
 * liked here and every local like is offered to the server, which refuses the ids it doesn't know.
 */
export function mergeStars(
  server: ReadonlySet<string>,
  local: ReadonlyMap<string, number>,
  base: { ids: ReadonlySet<string>; since: number } | null,
  unliked: ReadonlySet<string>,
): StarPlan {
  const plan: StarPlan = { star: [], unstar: [], like: [], unlike: [] };
  for (const id of server) {
    if (local.has(id)) continue;
    if (base?.ids.has(id) && unliked.has(id)) plan.unstar.push(id);
    else plan.like.push(id);
  }
  for (const [id, at] of local) {
    if (server.has(id)) continue;
    if (!base) plan.star.push(id);
    else if (base.ids.has(id)) plan.unlike.push(id);
    else if (at >= base.since) plan.star.push(id);
  }
  return plan;
}
