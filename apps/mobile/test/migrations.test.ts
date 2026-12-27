// The schema migration runner (core/migrations.ts): the one place that keeps "never lose the library" true across
// updates. Runs against real SQLite (bun:sqlite) behind a small adapter with expo-sqlite's method names, so rollbacks
// are the database's own, not a fake's.
import { Database } from 'bun:sqlite';
import { describe, expect, mock, test } from 'bun:test';

// util.ts (localArtistId, used by a migration step) imports expo-crypto, a native module.
mock.module('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000000' }));

const { CREDENTIAL_SCRUB_VERSION, MIGRATIONS, MIGRATION_STEPS, runMigrations } = await import('../src/core/migrations');
const { localArtistId } = await import('../src/core/util');

function openDb() {
  const sql = new Database(':memory:');
  sql.exec('PRAGMA foreign_keys = ON');
  const db = {
    sql,
    execAsync: async (s: string) => void sql.exec(s),
    getFirstAsync: async <T>(s: string, ...p: never[]) => (sql.query(s).get(...p) as T | null) ?? null,
    getAllAsync: async <T>(s: string, ...p: never[]) => sql.query(s).all(...p) as T[],
    runAsync: async (s: string, ...p: unknown[]) => void sql.query(s).run(...(p as never[])),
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
  return db;
}
type TestDb = ReturnType<typeof openDb>;

const version = (db: TestDb) => (db.sql.query('PRAGMA user_version').get() as { user_version: number }).user_version;
const tables = (db: TestDb) =>
  (db.sql.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map((r) => r.name);

describe('the real migrations', () => {
  test('a fresh database gets every migration, in order, and user_version = their count', async () => {
    const db = openDb();
    await runMigrations(db);
    expect(version(db)).toBe(MIGRATIONS.length);
    expect(tables(db)).toEqual(
      expect.arrayContaining(['local_tracks', 'downloads', 'likes', 'playlists', 'playlist_tracks', 'recents', 'sync_tombstones', 'listen_days', 'listen_hours', 'listen_tracks', 'listen_remote']),
    );
    // Added by a later ALTER TABLE migration.
    expect((db.sql.query('PRAGMA table_info(playlists)').all() as { name: string }[]).map((c) => c.name)).toEqual(expect.arrayContaining(['cover', 'import_id']));
  });

  test('it reports the version the database had, so db.ts knows when to wipe pages after the login scrub', async () => {
    const db = openDb();
    expect(await runMigrations(db)).toBe(0);
    expect(await runMigrations(db)).toBe(MIGRATIONS.length);
    expect(CREDENTIAL_SCRUB_VERSION).toBeGreaterThan(0);
    expect(CREDENTIAL_SCRUB_VERSION).toBeLessThanOrEqual(MIGRATIONS.length);
  });

  test('running again changes nothing', async () => {
    const db = openDb();
    await runMigrations(db);
    db.sql.exec("INSERT INTO likes (key, track, liked_at) VALUES ('s:1', '{}', 1)");
    await runMigrations(db);
    expect(version(db)).toBe(MIGRATIONS.length);
    expect(db.sql.query('SELECT count(*) AS n FROM likes').get()).toEqual({ n: 1 });
  });

  test('an install from before the artist re-key keeps its rows and gets the new artist ids', async () => {
    const db = openDb();
    // Stop right before the migration that has the JS step (index 3 → version 3 → 4).
    await runMigrations(db, MIGRATIONS.slice(0, 3));
    expect(version(db)).toBe(3);
    const old = 'l:oldkey';
    db.sql.exec(
      `INSERT INTO local_tracks (id, title, artist, album, album_id, artist_id, mime_type, size_bytes, file, fingerprint, added_at)
       VALUES ('a', 'Song', 'Beyoncé', 'Alb', 'al', '${old}', 'audio/mpeg', 1, 'f', 'fp1', '2026-01-01'),
              ('b', 'Other', 'Same', 'Alb', 'al', '${localArtistId('Same')}', 'audio/mpeg', 1, 'g', 'fp2', '2026-01-01')`,
    );
    const json = JSON.stringify({ id: 'l:a', artistId: old });
    db.sql.exec(`INSERT INTO likes (key, track, liked_at) VALUES ('l:a', '${json}', 1)`);
    db.sql.exec(`INSERT INTO recents (key, track, played_at) VALUES ('l:a', '${json}', 1)`);
    db.sql.exec(`INSERT INTO playlists (id, name, created_at, updated_at) VALUES ('p', 'P', 'x', 'x')`);
    db.sql.exec(`INSERT INTO playlist_tracks (playlist_id, position, key, track) VALUES ('p', 0, 'l:a', '${json}')`);

    await runMigrations(db);

    expect(version(db)).toBe(MIGRATIONS.length);
    const fresh = localArtistId('Beyoncé');
    expect(db.sql.query("SELECT artist_id FROM local_tracks WHERE id = 'a'").get()).toEqual({ artist_id: fresh });
    for (const table of ['likes', 'recents', 'playlist_tracks'])
      expect(JSON.parse((db.sql.query(`SELECT track FROM ${table}`).get() as { track: string }).track).artistId).toBe(fresh);
    // Nothing was dropped.
    expect(db.sql.query('SELECT count(*) AS n FROM local_tracks').get()).toEqual({ n: 2 });
  });

  test('every step index has a migration to run after', () => {
    for (const k of Object.keys(MIGRATION_STEPS)) expect(Number(k)).toBeLessThan(MIGRATIONS.length);
  });
});

describe('the runner', () => {
  const noSteps = {} as Record<number, (db: TestDb) => Promise<void>>;

  test('applies migrations in order', async () => {
    const db = openDb();
    const ran: string[] = [];
    const steps = { 0: async () => void ran.push('step0'), 1: async () => void ran.push('step1') };
    await runMigrations(db, ['CREATE TABLE a (x)', 'CREATE TABLE b (x)', 'CREATE TABLE c (x)'], steps);
    expect(tables(db)).toEqual(['a', 'b', 'c']);
    expect(ran).toEqual(['step0', 'step1']);
    expect(version(db)).toBe(3);
  });

  test('resumes from user_version: earlier migrations and their steps are not run again', async () => {
    const db = openDb();
    db.sql.exec('CREATE TABLE a (x); PRAGMA user_version = 1');
    const ran: number[] = [];
    // CREATE TABLE a would throw if it ran again.
    await runMigrations(db, ['CREATE TABLE a (x)', 'CREATE TABLE b (x)', 'CREATE TABLE c (x)'], { 0: async () => void ran.push(0), 1: async () => void ran.push(1) });
    expect(tables(db)).toEqual(['a', 'b', 'c']);
    expect(ran).toEqual([1]);
    expect(version(db)).toBe(3);
  });

  test('a database already at the newest version is not touched', async () => {
    const db = openDb();
    db.sql.exec('PRAGMA user_version = 2');
    await runMigrations(db, ['CREATE TABLE a (x)', 'CREATE TABLE b (x)'], noSteps);
    expect(tables(db)).toEqual([]);
    expect(version(db)).toBe(2);
  });

  test('a failing SQL step rolls back and leaves user_version at the last good one', async () => {
    const db = openDb();
    await expect(runMigrations(db, ['CREATE TABLE a (x)', 'CREATE TABLE b (x); THIS IS NOT SQL', 'CREATE TABLE c (x)'], noSteps)).rejects.toThrow();
    expect(version(db)).toBe(1);
    // Not even the statements before the broken one survived.
    expect(tables(db)).toEqual(['a']);
  });

  test('the JS step runs in the migration\'s transaction: if it throws, the SQL and the version roll back too', async () => {
    const db = openDb();
    const steps = {
      1: async (d: TestDb) => {
        await d.runAsync("INSERT INTO a (x) VALUES ('half-done')");
        throw new Error('step failed');
      },
    };
    await expect(runMigrations(db, ['CREATE TABLE a (x)', 'CREATE TABLE b (x)'], steps)).rejects.toThrow('step failed');
    expect(version(db)).toBe(1);
    expect(tables(db)).toEqual(['a']);
    expect(db.sql.query('SELECT count(*) AS n FROM a').get()).toEqual({ n: 0 });
  });

  test('the JS step sees the SQL of its own migration', async () => {
    const db = openDb();
    let seen: unknown = null;
    await runMigrations(db, ['CREATE TABLE a (x); INSERT INTO a VALUES (7)'], {
      0: async (d: TestDb) => {
        seen = await d.getFirstAsync('SELECT x FROM a');
      },
    });
    expect(seen).toEqual({ x: 7 });
  });

  test('after a failed start, the next start finishes the job without losing earlier data', async () => {
    const db = openDb();
    const broken = ['CREATE TABLE a (x)', 'THIS IS NOT SQL'];
    await expect(runMigrations(db, broken, noSteps)).rejects.toThrow();
    db.sql.exec("INSERT INTO a (x) VALUES ('kept')");
    await runMigrations(db, ['CREATE TABLE a (x)', 'CREATE TABLE b (x)'], noSteps);
    expect(version(db)).toBe(2);
    expect(db.sql.query('SELECT x FROM a').get()).toEqual({ x: 'kept' });
  });
});

describe('the login scrub and the wipe after it', () => {
  test('CREDENTIAL_SCRUB_VERSION is the migration that scrubs the saved logins', () => {
    expect(MIGRATIONS[CREDENTIAL_SCRUB_VERSION - 1]).toContain("'$.streamUri', ''");
    // and no other migration does
    expect(MIGRATIONS.filter((sql) => sql.includes("'$.streamUri', ''"))).toHaveLength(1);
  });
});

test('the folder migration keeps old imports at the root and stores new relative paths', async () => {
  const db = openDb();
  await runMigrations(db, MIGRATIONS.slice(0, 8));
  db.sql.exec(`INSERT INTO local_tracks (id, title, artist, album, album_id, artist_id, mime_type, size_bytes, file, fingerprint, added_at)
    VALUES ('a', 'Song', 'Artist', 'Album', 'al', 'ar', 'audio/mpeg', 1, 'local/f', 'fp1', '2026-12-26')`);
  await runMigrations(db);
  expect(db.sql.query('SELECT file, source_path FROM local_tracks WHERE id = ?').get('a')).toEqual({ file: 'local/f', source_path: null });
  db.sql.query('UPDATE local_tracks SET source_path = ? WHERE id = ?').run('Music/Disc 1/Track.mp3', 'a');
  expect(db.sql.query('SELECT source_path FROM local_tracks WHERE id = ?').get('a')).toEqual({ source_path: 'Music/Disc 1/Track.mp3' });
});

test('v9 phone imports keep their paths and can resume composer backfill after restart', async () => {
  const db = openDb();
  await runMigrations(db, MIGRATIONS.slice(0, 9));
  db.sql.exec(`INSERT INTO local_tracks (id,title,artist,album,album_id,artist_id,mime_type,size_bytes,file,fingerprint,added_at,source_path)
    VALUES ('a','Song','Artist','Album','al','ar','audio/mpeg',99,'local/f','fp','2026-12-26','Album/Song.mp3')`);
  expect(await runMigrations(db)).toBe(9);
  expect(db.sql.query('SELECT id, file, source_path, composer FROM local_tracks').get()).toEqual({
    id: 'a', file: 'local/f', source_path: 'Album/Song.mp3', composer: null,
  });
  db.sql.exec("UPDATE local_tracks SET composer = 'Test' WHERE composer IS NULL");
  await runMigrations(db);
  expect(db.sql.query('SELECT composer FROM local_tracks').get()).toEqual({ composer: 'Test' });
});
