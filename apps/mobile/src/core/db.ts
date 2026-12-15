import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

import { wipeAfterScrub, type WipeFlag } from './db-wipe';
import { runMigrations } from './migrations';
import { kv } from './settings';

const WIPE_KEY = 'db.scrubWiped';
const wipeFlag: WipeFlag = { done: () => kv.getString(WIPE_KEY) === '1', setDone: () => kv.set(WIPE_KEY, '1') };

let dbPromise: Promise<SQLiteDatabase> | null = null;

async function open(): Promise<SQLiteDatabase> {
  const db = await openDatabaseAsync('blednify.db');
  // secure_delete: deleted and overwritten rows are zeroed, so a removed login or song never lingers in free pages.
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL; PRAGMA secure_delete = ON;');
  const from = await runMigrations(db);
  await wipeAfterScrub(db, from, wipeFlag);
  return db;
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
