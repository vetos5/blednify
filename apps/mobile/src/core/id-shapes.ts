/**
 * Whether the saved Subsonic server's ids may be judged by their shape (subsonic.ts `isSubsonicId`). The verdict is per
 * server address and login, kept across launches, because the first star sync and the first covers run before a library
 * page has been read. It only ever turns the shape test off, after the server's own songs showed it is wrong for it.
 */
import { getServerBase, getSubsonic, kv } from './settings';
import { mostlyForeignShaped, wireIdShapes } from './subsonic';

const KEY = 'subsonic.idShapesOff';

const sigOf = (): string | null => {
  const auth = getSubsonic();
  return auth ? `${getServerBase()}\n${auth.user}` : null;
};

let memo: { sig: string; off: boolean } | null = null;

function isOff(): boolean {
  const sig = sigOf();
  if (!sig) return false;
  if (memo?.sig !== sig) memo = { sig, off: kv.getString(KEY) === sig };
  return memo.off;
}

/** Starts judging by what the server sends. Called once, at startup; `rebuild` runs when the test is turned off for the saved server. */
export function startIdShapes(rebuild: () => void): void {
  memo = null;
  wireIdShapes({
    trusted: () => !isOff(),
    learn(ids) {
      const sig = sigOf();
      if (!sig || isOff() || !mostlyForeignShaped(ids)) return;
      kv.set(KEY, sig);
      memo = { sig, off: true };
      // Covers and rows already built under the old verdict were left out: build them again.
      rebuild();
    },
  });
}
