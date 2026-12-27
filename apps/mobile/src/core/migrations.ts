import type { SQLiteDatabase } from 'expo-sqlite';

import { localArtistId } from './util';

/** Ordered schema migrations; index + 1 === PRAGMA user_version after applying. Append only. */
export const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE local_tracks (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    artist TEXT NOT NULL,
    album TEXT NOT NULL,
    album_id TEXT NOT NULL,
    artist_id TEXT NOT NULL,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    track_number INTEGER,
    disc_number INTEGER,
    year INTEGER,
    genre TEXT,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    file TEXT NOT NULL,
    art TEXT,
    fingerprint TEXT NOT NULL,
    added_at TEXT NOT NULL
  );
  CREATE INDEX local_tracks_added ON local_tracks(added_at DESC);
  CREATE INDEX local_tracks_album ON local_tracks(album_id);
  CREATE INDEX local_tracks_artist ON local_tracks(artist_id);
  CREATE UNIQUE INDEX local_tracks_fingerprint ON local_tracks(fingerprint);

  CREATE TABLE downloads (
    key TEXT PRIMARY KEY NOT NULL,
    track TEXT NOT NULL,
    album_id TEXT NOT NULL,
    artist_id TEXT NOT NULL,
    file TEXT NOT NULL,
    art TEXT,
    size_bytes INTEGER NOT NULL,
    completed_at INTEGER NOT NULL
  );
  CREATE INDEX downloads_completed ON downloads(completed_at DESC);
  CREATE INDEX downloads_album ON downloads(album_id);
  CREATE INDEX downloads_artist ON downloads(artist_id);

  CREATE TABLE likes (
    key TEXT PRIMARY KEY NOT NULL,
    track TEXT NOT NULL,
    liked_at INTEGER NOT NULL
  );
  CREATE INDEX likes_liked_at ON likes(liked_at DESC);

  CREATE TABLE playlists (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX playlists_updated ON playlists(updated_at DESC);

  CREATE TABLE playlist_tracks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    playlist_id TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    key TEXT NOT NULL,
    track TEXT NOT NULL
  );
  CREATE INDEX playlist_tracks_position ON playlist_tracks(playlist_id, position);
  CREATE INDEX playlist_tracks_key ON playlist_tracks(key);

  CREATE TABLE recents (
    key TEXT PRIMARY KEY NOT NULL,
    track TEXT NOT NULL,
    played_at INTEGER NOT NULL
  );
  CREATE INDEX recents_played ON recents(played_at DESC);
  `,
  // Imported playlists: cover = server path of the original's cover; import_id = server import job it mirrors.
  `
  ALTER TABLE playlists ADD COLUMN cover TEXT;
  ALTER TABLE playlists ADD COLUMN import_id TEXT;
  `,
  // Library backup: deletions the server copy has to learn about (see core/library-sync).
  `
  CREATE TABLE sync_tombstones (
    kind TEXT NOT NULL,
    id TEXT NOT NULL,
    at INTEGER NOT NULL,
    PRIMARY KEY (kind, id)
  );
  `,
  // On-device artists: ids from the accent/punctuation-insensitive artist key (the JS step below re-keys rows).
  `SELECT 1;`,
  // Listening stats (see core/stats): per-day totals only, never single listens. listen_remote holds other devices'
  // partitions from the encrypted server copy.
  `
  CREATE TABLE listen_days (
    day TEXT NOT NULL,
    key TEXT NOT NULL,
    plays INTEGER NOT NULL DEFAULT 0,
    ms INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (day, key)
  );
  CREATE TABLE listen_hours (
    day TEXT NOT NULL,
    hour INTEGER NOT NULL,
    ms INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (day, hour)
  );
  CREATE TABLE listen_tracks (
    key TEXT PRIMARY KEY NOT NULL,
    info TEXT NOT NULL
  );
  CREATE TABLE listen_remote (
    device TEXT PRIMARY KEY NOT NULL,
    rev INTEGER NOT NULL,
    data TEXT NOT NULL
  );
  `,
  // What a download was made at when it isn't the original file (JSON { format, kbps }, see stream-quality-pure):
  // the quality badge shows the copy on the phone, not the server's file. NULL = the original.
  `ALTER TABLE downloads ADD COLUMN quality TEXT;`,
  // A server song's saved JSON held its stream and cover URLs, which carry the Navidrome / Jellyfin login. They are
  // rebuilt from the id on every read, so the copies go: streamUri empty, artworkUri only "has a cover" (see
  // core/url-secrets.ts). On-device songs ('local') keep their real file URIs. json_valid guards a row that isn't JSON
  // (SQLite doesn't promise to test it before json_extract, hence the CASE).
  ['likes', 'recents', 'playlist_tracks', 'downloads']
    .map(
      (table) => `UPDATE ${table}
        SET track = json_set(track, '$.streamUri', '', '$.artworkUri',
          CASE WHEN json_extract(track, '$.artworkUri') IS NULL THEN NULL ELSE 'art' END)
        WHERE CASE WHEN json_valid(track) THEN json_extract(track, '$.origin') = 'remote' ELSE 0 END;`,
    )
    .join('\n'),
  `
  ALTER TABLE local_tracks ADD COLUMN codec TEXT;
  ALTER TABLE local_tracks ADD COLUMN channels INTEGER;
  ALTER TABLE local_tracks ADD COLUMN immersive TEXT;
  `,
  'ALTER TABLE local_tracks ADD COLUMN source_path TEXT;',
  // NULL marks imports still to read. An empty string means the file has no composer tag.
  'ALTER TABLE local_tracks ADD COLUMN composer TEXT;',
];

/**
 * `user_version` once the login scrub above has run (the 7th migration: a named number next to it, which the migrations
 * test pins to the scrub's SQL, instead of finding it by its text). A database that was older when the app started gets its
 * freed pages wiped afterwards (db-wipe.ts), because UPDATE leaves the old bytes in the WAL file and in free space until reused.
 */
export const CREDENTIAL_SCRUB_VERSION = 7;

/** JS steps that run right after the SQL migration with the same index, in its transaction. */
export const MIGRATION_STEPS: Record<number, (db: SQLiteDatabase) => Promise<void>> = {
  3: async (db) => {
    const rows = await db.getAllAsync<{ id: string; artist: string; artist_id: string }>('SELECT id, artist, artist_id FROM local_tracks');
    for (const r of rows) {
      const id = localArtistId(r.artist);
      if (id === r.artist_id) continue;
      await db.runAsync('UPDATE local_tracks SET artist_id = ? WHERE id = ?', id, r.id);
      for (const table of ['likes', 'recents', 'playlist_tracks'])
        await db.runAsync(`UPDATE ${table} SET track = json_set(track, '$.artistId', ?) WHERE key = ?`, id, `l:${r.id}`);
    }
  },
};

/** The slice of the SQLite database `runMigrations` needs (the real one in the app, bun:sqlite behind an adapter in tests). */
export type MigrationDb = Pick<SQLiteDatabase, 'execAsync' | 'getFirstAsync' | 'withTransactionAsync'>;

/**
 * Brings the database to the newest schema. Each step runs in its own transaction: the SQL, the JS step with the
 * same index and the `user_version` bump commit together or not at all, so a failure leaves the library exactly
 * as it was and the next start retries that step. A database already at (or past) the newest version is untouched.
 * This is the one place that keeps "never lose the user's library" true across updates (test/migrations.test.ts).
 * Returns the version the database had before (0 for a new one).
 */
export async function runMigrations<Db extends MigrationDb>(
  db: Db,
  migrations: readonly string[] = MIGRATIONS,
  steps: Record<number, (db: Db) => Promise<void>> = MIGRATION_STEPS as unknown as Record<number, (db: Db) => Promise<void>>,
): Promise<number> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const from = row?.user_version ?? 0;
  for (let v = from; v < migrations.length; v++) {
    const sql = migrations[v]!;
    const next = v + 1;
    await db.withTransactionAsync(async () => {
      await db.execAsync(sql);
      await steps[v]?.(db);
      await db.execAsync(`PRAGMA user_version = ${next}`);
    });
  }
  return from;
}
