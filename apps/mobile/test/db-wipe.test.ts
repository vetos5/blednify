// The wipe after the login scrub (core/db-wipe.ts) must be retried until it has finished once: a kill between the
// migration and the wipe, or a failing wipe, may not leave the old bytes in the WAL for good.
import { describe, expect, spyOn, test } from 'bun:test';

import { wipeAfterScrub } from '../src/core/db-wipe';

function fakeDb(failAt?: string) {
  const ran: string[] = [];
  return {
    ran,
    execAsync: async (sql: string) => {
      ran.push(sql);
      if (failAt && sql.includes(failAt)) throw new Error('disk full');
    },
  };
}
function fakeFlag(initial = false) {
  const f = { value: initial, done: () => f.value, setDone: () => void (f.value = true) };
  return f;
}
// The scrub is migration 7 (migrations.ts CREDENTIAL_SCRUB_VERSION, pinned in migrations.test.ts); the wipe only needs to know the database is not new.
const BEFORE_SCRUB = 6;
const AFTER_SCRUB = 9;
const STEPS = ['PRAGMA wal_checkpoint(TRUNCATE);', 'VACUUM;', 'PRAGMA wal_checkpoint(TRUNCATE);'];

describe('wipeAfterScrub', () => {
  test('an upgraded database is wiped once and the flag is set afterwards', async () => {
    const db = fakeDb();
    const flag = fakeFlag();
    expect(await wipeAfterScrub(db, BEFORE_SCRUB, flag)).toBe(true);
    expect(db.ran).toEqual(STEPS);
    expect(flag.value).toBe(true);
    // the next open does nothing
    expect(await wipeAfterScrub(db, AFTER_SCRUB, flag)).toBe(true);
    expect(db.ran).toEqual(STEPS);
  });

  test('a wipe that fails leaves the flag unset, and the next open runs it again', async () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    const flag = fakeFlag();
    const broken = fakeDb('VACUUM');
    expect(await wipeAfterScrub(broken, BEFORE_SCRUB, flag)).toBe(false);
    expect(flag.value).toBe(false);
    // The next open: the scrub is behind it by now (the database is at or past its version), the flag is still unset.
    const fine = fakeDb();
    expect(await wipeAfterScrub(fine, AFTER_SCRUB, flag)).toBe(true);
    expect(fine.ran).toEqual(STEPS);
    expect(flag.value).toBe(true);
    warn.mockRestore();
  });

  test('an app killed between the migration and the wipe: the first open of a build with the flag wipes a database already past the scrub', async () => {
    const db = fakeDb();
    const flag = fakeFlag();
    await wipeAfterScrub(db, AFTER_SCRUB, flag);
    expect(db.ran).toEqual(STEPS);
    expect(flag.value).toBe(true);
  });

  test('a brand-new database has nothing old to wipe: no VACUUM, flag set', async () => {
    const db = fakeDb();
    const flag = fakeFlag();
    expect(await wipeAfterScrub(db, 0, flag)).toBe(true);
    expect(db.ran).toEqual([]);
    expect(flag.value).toBe(true);
  });
});
