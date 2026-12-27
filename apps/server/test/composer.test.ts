import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp, createContext } from "../src/app";
import { loadConfig } from "../src/config";
import { wav } from "./fixtures";

test("a v6 library reads composer tags once, keeping song identity, dates and file timestamps", async () => {
  const root = mkdtempSync(join(tmpdir(), "blednify-composers-"));
  const config = loadConfig({ MUSIC_DIR: join(root, "music"), DATA_DIR: join(root, "data"), NODE_ENV: "test", ALLOW_OPEN_READS: "1" });
  mkdirSync(config.musicDir);
  writeFileSync(join(config.musicDir, "old.wav"), wav({ title: "Example", composer: "Anna; Ben" }));
  let ctx = createContext(config);
  try {
    await ctx.scanner.scan();
    const before = ctx.lib.listTracks({ offset: 0, limit: 1 }).items[0]!;
    const state = ctx.lib.fileStates().get("old.wav")!;
    ctx.db.sql.exec("ALTER TABLE tracks DROP COLUMN composer; PRAGMA user_version = 6");
    ctx.db.sql.close();
    ctx = createContext(config);
    expect(ctx.lib.fileStates().get("old.wav")).toEqual({ ...state, audioMetadata: false });
    expect(await ctx.scanner.scan()).toMatchObject({ added: 0, removed: 0, total: 1 });
    const response = await createApp(ctx).request("/api/tracks/" + before.id);
    expect(await response.json()).toMatchObject({ id: before.id, addedAt: before.addedAt, composer: "Anna; Ben" });
    expect(ctx.lib.listTracks({ offset: 0, limit: 1 }).items[0]?.composer).toBe("Anna; Ben");
    expect(ctx.lib.fileStates().get("old.wav")).toEqual(state);
  } finally {
    ctx.db.sql.close();
    rmSync(root, { recursive: true, force: true });
  }
});
