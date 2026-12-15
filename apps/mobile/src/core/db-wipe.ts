/**
 * The wipe that follows the login scrub (migrations.ts `CREDENTIAL_SCRUB_VERSION`): UPDATE leaves the scrubbed rows' old
 * bytes in the WAL file and in free pages, so the database is checkpointed, rebuilt (VACUUM) and the WAL truncated.
 *
 * A kill between the migration and the wipe, or a wipe that failed (a full disk), must not leave those bytes for good, so a
 * flag says the wipe finished and every open without it tries again. A brand-new database has nothing old to wipe.
 */
import type { SQLiteDatabase } from 'expo-sqlite';

/** Whether the wipe has finished: kept outside the database (a wipe that rebuilds the database must not depend on it). */
export type WipeFlag = { done(): boolean; setDone(): void };

type Wipeable = Pick<SQLiteDatabase, 'execAsync'>;

/**
 * Runs the wipe when this database (its version before this open's migrations: `from`) may still hold old bytes and the
 * flag isn't set; sets the flag only after every step succeeded. Never fatal: the library opens either way, and the
 * data SQLite returns is already clean. Returns whether the database is known clean afterwards.
 */
export async function wipeAfterScrub(db: Wipeable, from: number, flag: WipeFlag): Promise<boolean> {
  if (flag.done()) return true;
  // from 0: created by this version, scrub included from the start. Older than the scrub: it just ran. Newer: it ran on an
  // earlier open and the wipe after it didn't finish (or this build is the first to keep the flag).
  if (from === 0) {
    flag.setDone();
    return true;
  }
  try {
    await db.execAsync('PRAGMA wal_checkpoint(TRUNCATE);');
    await db.execAsync('VACUUM;');
    await db.execAsync('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch (e) {
    console.warn(`[db] wiping old pages after the login scrub failed (database was at version ${from}); will retry on the next open`, e);
    return false;
  }
  flag.setDone();
  return true;
}
