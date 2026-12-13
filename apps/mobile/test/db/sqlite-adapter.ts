// Real SQLite (bun:sqlite) behind expo-sqlite's method names, for tests that run core modules against the real
// migrations. Use with `mock.module('expo-sqlite', () => ({ openDatabaseAsync: async () => sharedDb }))`.
// core/db.ts keeps the database it opened first for the whole test run, so every file shares this one (the first to
// open it wins): each test file empties the tables it uses before each test.
import { Database } from 'bun:sqlite';

export function sqliteAdapter() {
  const sql = new Database(':memory:');
  sql.exec('PRAGMA foreign_keys = ON');
  return {
    sql,
    execAsync: async (s: string) => void sql.exec(s),
    getFirstAsync: async <T>(s: string, ...p: never[]) => (sql.query(s).get(...p) as T | null) ?? null,
    getAllAsync: async <T>(s: string, ...p: never[]) => sql.query(s).all(...p) as T[],
    runAsync: async (s: string, ...p: unknown[]) => {
      const r = sql.query(s).run(...(p as never[]));
      return { changes: r.changes, lastInsertRowId: Number(r.lastInsertRowid) };
    },
    withTransactionAsync: async (task: () => Promise<void>) => {
      sql.exec('BEGIN');
      try {
        await task();
        sql.exec('COMMIT');
      } catch (e) {
        sql.exec('ROLLBACK');
        throw e;
      }
    },
  };
}

export const sharedDb = sqliteAdapter();
