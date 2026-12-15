import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

import { CREDENTIAL_SCRUB_VERSION, runMigrations } from './migrations';

let dbPromise: Promise<SQLiteDatabase> | null = null;

async function open(): Promise<SQLiteDatabase> {
  const db = await openDatabaseAsync('blednify.db');
  // secure_delete: deleted and overwritten rows are zeroed, so a removed login or song never lingers in free pages.
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL; PRAGMA secure_delete = ON;');
  const from = await runMigrations(db);
  if (from > 0 && from < CREDENTIAL_SCRUB_VERSION) await wipeOldPages(db);
  return db;
}

/**
 * Once, after the login scrub ran on an existing library: the scrubbed rows' old bytes are still in the WAL file and
 * in free space. Checkpoint, rebuild the file (VACUUM) and truncate the WAL, so they are gone from disk. Never fatal:
 * the library opens either way, and the data SQLite returns is already clean.
 */
async function wipeOldPages(db: SQLiteDatabase): Promise<void> {
  try {
    await db.execAsync('PRAGMA wal_checkpoint(TRUNCATE);');
    await db.execAsync('VACUUM;');
    await db.execAsync('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch (e) {
    console.warn('[db] wiping old pages after the login scrub failed', e);
  }
}

export function getDb(): Promise<SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = open().catch((e) => {
      dbPromise = null;
      throw e;
    });
  }
  return dbPromise;
}

let writeChain: Promise<unknown> = Promise.resolve();

/** Serialized write transaction. All multi-statement writes go through here so they never interleave. */
export function writeTx<T>(task: (db: SQLiteDatabase) => Promise<T>): Promise<T> {
  const run = writeChain.then(async () => {
    const db = await getDb();
    let result!: T;
    await db.withTransactionAsync(async () => {
      result = await task(db);
    });
    return result;
  });
  writeChain = run.catch(() => undefined);
  return run;
}

/** Escape a user string for `LIKE ? ESCAPE '\'`. */
export const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
