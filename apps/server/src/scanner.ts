import { existsSync, mkdirSync } from "node:fs";
import { link, readdir, realpath, rename, rm, stat } from "node:fs/promises";
import { basename, extname, join, relative, sep } from "node:path";
import { eac3InMp4, rawAc4, rawEac3 } from "./dolby-bitstream";
import { trueHdInMatroska } from "./matroska-dolby";
import { probeAc4, probeAudio } from "./audio-probe";
import { parseFile, type ICommonTagsResult } from "music-metadata";
import { replayGainOf } from "./replaygain";
import type { ArtworkCache } from "./artwork";
import { albumId, artistId, audioMime, trackId, UNKNOWN_ALBUM, UNKNOWN_ARTIST } from "./ids";
import { toTrack, type Library, type Track, type TrackRow } from "./library";

/**
 * `held`: songs whose files are missing but were kept because removing them needs confirmation (see `scan`);
 * `heldFolders`: the folders they were in (most songs first, at most HELD_FOLDERS), so the admin can tell an
 * unmounted drive from a deliberate delete. `heldWithCopy`: how many of the held songs have an identical copy
 * elsewhere in the library; confirming moves those onto their copy (likes and playlists keep them), only the
 * rest are removed. Omitted when 0.
 */
export type ScanResult = {
  added: number;
  removed: number;
  total: number;
  held?: number;
  heldFolders?: string[];
  heldWithCopy?: number;
};

const HELD_FOLDERS = 5;

/** Tag text compared case-, accent- and spacing-insensitively (retaggers normalise these). */
const foldTag = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Folders of the given relative paths, most files first ("" is the music folder itself). */
function foldersOf(rels: readonly string[]): string[] {
  const counts = new Map<string, number>();
  for (const rel of rels) {
    const dir = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";
    counts.set(dir, (counts.get(dir) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, HELD_FOLDERS).map(([d]) => d);
}

/**
 * A scan removes at most this many songs on its own. More missing files at once is what an unmounted drive or
 * folder looks like, and every app would drop those songs from likes and playlists, so they stay until confirmed.
 */
export const REMOVE_WITHOUT_CONFIRM = 20;
/** meta key of the last scan's held songs ({ count, folders }). */
const HELD_META = "scan.held";

type FoundFile = { abs: string; rel: string; size: number; mtimeMs: number; birthMs: number };

/** An uploaded file failed validation (maps to 422; anything else from `indexUploads` is a server-side failure). */
export class InvalidAudioError extends Error {}

const PARSE_CONCURRENCY = 4;
const BATCH = 200;

/** `a/b/c.mp3`, always `/`-separated so ids are stable across platforms. */
const toRel = (root: string, abs: string) => relative(root, abs).split(sep).join("/");

/**
 * Recursively lists supported audio files; follows symlinks, skips dot-files/dirs. Throws when the root itself is
 * unreadable. Unreadable subdirectories are reported in `unreadable` (relative paths) so their tracks are kept.
 */
async function walk(root: string): Promise<{ files: FoundFile[]; unreadable: string[] }> {
  const out: FoundFile[] = [];
  const unreadable: string[] = [];
  const seenDirs = new Set<string>();
  const visit = async (dir: string): Promise<void> => {
    const isRoot = dir === root;
    let real: string;
    let entries;
    try {
      real = await realpath(dir);
      if (seenDirs.has(real)) return; // symlink loop
      seenDirs.add(real);
      entries = await readdir(dir, { withFileTypes: true });
    } catch (err) {
      if (isRoot) throw new Error(`music folder ${root} is not readable: ${(err as Error).message}`);
      console.warn(`[scan] cannot read ${dir}: ${(err as Error).message}`);
      unreadable.push(toRel(root, dir));
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith(".")) continue;
      const abs = join(dir, e.name);
      if (e.isDirectory()) {
        await visit(abs);
        continue;
      }
      if (!e.isFile() && !e.isSymbolicLink()) continue;
      const isAudio = audioMime(e.name) !== null;
      if (e.isFile() && !isAudio) continue;
      try {
        const st = await stat(abs);
        if (st.isDirectory()) await visit(abs);
        else if (st.isFile() && isAudio)
          out.push({ abs, rel: toRel(root, abs), size: st.size, mtimeMs: Math.floor(st.mtimeMs), birthMs: st.birthtimeMs });
      } catch {
        // dangling symlink or file vanished mid-scan
      }
    }
  };
  await visit(root);
  return { files: out, unreadable };
}

/** "01 - Artist - Title" / "01. Title" / "Artist - Title" → parts. */
function parseFileName(path: string): { title: string; artist: string | null; trackNo: number | null } {
  let name = basename(path, extname(path)).replace(/_/g, " ").trim();
  let trackNo: number | null = null;
  const num = /^(\d{1,3})(?:\s*[-.)]\s*|\s+)(.+)$/.exec(name);
  if (num) {
    trackNo = Number(num[1]);
    name = num[2]!;
  }
  const dash = name.indexOf(" - ");
  if (dash > 0) return { artist: name.slice(0, dash).trim(), title: name.slice(dash + 3).trim() || name, trackNo };
  return { artist: null, title: name || basename(path), trackNo };
}

/** Untagged files in an "Artist/Album/track.ext" layout → artist and album from the folders. */
function parseFolders(rel: string): { artist: string | null; album: string | null } {
  const dirs = rel
    .split(/[\\/]/)
    .slice(0, -1)
    .filter((d) => d && d !== "uploads" && !/^(cd|dis[ck])\s*\d+$/i.test(d));
  if (dirs.length >= 2) return { artist: dirs[dirs.length - 2]!, album: dirs[dirs.length - 1]! };
  return { artist: null, album: null };
}

// eslint-disable-next-line no-control-regex -- NUL padding in tag strings
const clean = (s: string | undefined | null) => s?.replace(/\u0000/g, "").trim() || null;
const posInt = (n: number | null | undefined) => (n != null && Number.isInteger(n) && n > 0 ? n : null);

/** Reads tags + stream info and produces a DB row. Throws if the file is not parseable audio. */
async function readTrack(f: FoundFile, addedAt: string, strict = false, ffprobe = "ffprobe"): Promise<TrackRow> {
  const mime = audioMime(f.rel)!;
  const meta = await parseFile(f.abs, { duration: true }).catch(() => null);
  const common: Partial<ICommonTagsResult> = meta?.common ?? {};
  const file = Bun.file(f.abs);
  const read = async (offset: number, length: number) => new Uint8Array(await file.slice(offset, offset + length).arrayBuffer());
  const raw = mime === "audio/eac3" ? rawEac3(await read(0, 128 * 1024), f.size) : null;
  const mp4 = mime === "audio/mp4" ? await eac3InMp4({ size: f.size, read }) : null;
  const ac4Head = mime === "audio/ac4" ? await read(0, 128 * 1024) : null;
  const ac4Timing = ac4Head && rawAc4(ac4Head, f.size);
  const ac4 = ac4Head?.[0] === 0xac && (ac4Head[1] === 0x40 || ac4Head[1] === 0x41)
    ? await probeAc4(f.abs) : null;
  const probe = ac4 ?? (mime === "audio/eac3" || mime === "audio/x-matroska" || mp4 ||
    (!meta?.format.duration && (mime === "audio/ac3" || mime === "audio/ac4" || mime === "audio/mp4"))
    ? await probeAudio(f.abs, ffprobe) : null);
  const codec = mp4 || raw ? "eac3" : ac4Timing ? "ac4" : probe?.codec_name ?? meta?.format.codec;
  const trueHd = mime === "audio/x-matroska" && /truehd/i.test(codec ?? "");
  const immersive = mp4?.immersive ?? raw?.immersive ?? ac4?.immersive ??
    (trueHd && await trueHdInMatroska({ size: f.size, read }) ? "atmos" :
      /^(Dolby Digital Plus|Dolby TrueHD) \+ Dolby Atmos$/.test(probe?.profile ?? "") ? "atmos" : null);
  const format = {
    ...meta?.format,
    container: meta?.format.container ?? (raw || ac4Timing || probe?.codec_name ? mime : undefined),
    duration: meta?.format.duration || Number(probe?.duration) || raw?.duration || ac4Timing?.duration || 0,
    codec,
    numberOfChannels: mp4?.channels ?? probe?.channels ?? raw?.channels ?? meta?.format.numberOfChannels,
    sampleRate: meta?.format.sampleRate ?? (Number(probe?.sample_rate) || raw?.sampleRate || ac4Timing?.sampleRate),
    bitrate: meta?.format.bitrate ?? (Number(probe?.bit_rate) || raw?.bitrate || ac4Timing?.bitrate),
    lossless: meta?.format.lossless ?? probe?.codec_name === "truehd",
  };
  const rg = meta ? replayGainOf(meta) : null;
  if (!format.container || !Number.isFinite(format.duration) || format.duration <= 0) throw new Error("not an audio file");
  // Cheap sanity checks for every file: random bytes can parse as a few frames of a sub-second "track" with an
  // impossible bitrate.
  const lossyOverMax = /^(MPEG|ADTS)/.test(format.container) && (format.bitrate ?? 0) > 640_000;
  if (format.duration < 0.1 || lossyOverMax) throw new Error("not an audio file");
  if (strict) {
    // Random bytes can masquerade as a few MPEG/ADTS frames: require the decoded stream to account for
    // a sane share of the file (excluding embedded pictures), and no flood of parser warnings.
    const pictureBytes = common.picture?.reduce((n, p) => n + p.data.byteLength, 0) ?? 0;
    const audioBytes = format.bitrate ? (format.duration * format.bitrate) / 8 : Number.POSITIVE_INFINITY;
    if (audioBytes < 0.25 * Math.max(1, f.size - pictureBytes) || (meta?.quality.warnings.length ?? 0) >= 25)
      throw new Error("corrupt audio file");
  }
  const fromName = parseFileName(f.rel);
  const fromDirs = parseFolders(f.rel);
  const artist =
    clean(common.artist) ?? clean(common.artists?.join(", ")) ?? fromName.artist ?? fromDirs.artist ?? UNKNOWN_ARTIST;
  const album = clean(common.album) ?? fromDirs.album ?? UNKNOWN_ALBUM;
  const albumArtist = clean(common.albumartist) ?? artist;
  const year = posInt(common.year);
  return {
    id: trackId(f.rel),
    path: f.rel,
    title: clean(common.title) ?? fromName.title,
    artist,
    artist_id: artistId(artist),
    album,
    album_id: albumId(albumArtist, album),
    album_artist: albumArtist,
    album_artist_id: artistId(albumArtist),
    duration_ms: Math.max(0, Math.round((format.duration ?? 0) * 1000)),
    track_no: posInt(common.track?.no) ?? (common.title ? null : fromName.trackNo),
    disc_no: posInt(common.disk?.no),
    year: year && year < 10000 ? year : null,
    genre: clean(common.genre?.[0]),
    composer: clean(common.composer?.join("; ")),
    mime,
    size: f.size,
    mtime_ms: f.mtimeMs,
    bitrate: format.bitrate ? Math.round(format.bitrate / 1000) : null,
    has_art: (common.picture?.length ?? 0) > 0 ? 1 : 0,
    added_at: addedAt,
    codec: format.codec?.trim() || null,
    channels: posInt(format.numberOfChannels),
    immersive,
    sample_rate: format.sampleRate ? Math.round(format.sampleRate) : null,
    bit_depth: format.lossless && format.bitsPerSample ? format.bitsPerSample : null,
    lossless: format.lossless ? 1 : 0,
    rg_track_gain: rg?.trackGain ?? null,
    rg_track_peak: rg?.trackPeak ?? null,
    rg_album_gain: rg?.albumGain ?? null,
    rg_album_peak: rg?.albumPeak ?? null,
  };
}

/** Moves an upload into place without clobbering (hard link), falling back to rename where links are unsupported. */
async function place(tmp: string, final: string): Promise<void> {
  try {
    await link(tmp, final);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EEXIST") throw err;
    await rename(tmp, final);
    return;
  }
  await rm(tmp, { force: true });
}

async function pool<T>(items: T[], n: number, fn: (item: T) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) await fn(items[i++]!);
    }),
  );
}

export class Scanner {
  private running: Promise<ScanResult> | null = null;
  private queued: Promise<ScanResult> | null = null;
  private queuedConfirm = 0;
  /** rel path → "size:mtime" of files that failed to parse; skipped until they change. */
  private readonly unreadable = new Map<string, string>();

  constructor(
    private readonly musicDir: string,
    private readonly lib: Library,
    private readonly art: ArtworkCache,
    private readonly ffprobe = "ffprobe",
  ) {
    mkdirSync(musicDir, { recursive: true });
    // The last scan's held songs survive a restart, so the admin is warned before the startup scan finishes.
    const held = lib.getMeta<{ count: number; folders: string[]; withCopy?: number }>(HELD_META);
    if (held && Number.isInteger(held.count) && held.count > 0 && Array.isArray(held.folders)) {
      this.lastHeld = held.count;
      this.lastHeldFolders = held.folders.filter((f) => typeof f === "string");
      // Saved by servers from before `withCopy` existed: unknown, so 0 (the warning then errs on the side of loss).
      const w = held.withCopy;
      this.lastHeldWithCopy = Number.isInteger(w) && w! >= 0 ? Math.min(w!, held.count) : 0;
    }
  }

  get scanning(): boolean {
    return this.running !== null;
  }

  /** Songs the last finished scan kept although their files are missing (0 when none); shown to the admin. */
  get held(): number {
    return this.lastHeld;
  }
  /** Folders of those songs (see `ScanResult.heldFolders`). */
  get heldFolders(): string[] {
    return this.lastHeldFolders;
  }
  /** How many of those songs would follow an identical copy if the removal were confirmed. */
  get heldWithCopy(): number {
    return this.lastHeldWithCopy;
  }
  private lastHeld = 0;
  private lastHeldFolders: string[] = [];
  private lastHeldWithCopy = 0;

  /**
   * Runs an incremental scan. Calls during a running scan coalesce into one follow-up scan.
   * Files found again under another path (same size, duration and type) keep their songs as moves. Missing files
   * are removed only when there are at most `REMOVE_WITHOUT_CONFIRM` of them and the folder isn't empty (an
   * unmounted volume), or when `confirmRemove` (an explicit rescan the admin confirmed) is at least their number;
   * otherwise they are kept and reported as `held`.
   */
  scan(confirmRemove = 0): Promise<ScanResult> {
    if (!this.running) {
      this.running = this.run(confirmRemove).finally(() => {
        this.running = null;
      });
      return this.running;
    }
    this.queuedConfirm = Math.max(this.queuedConfirm, confirmRemove);
    this.queued ??= this.running
      .catch(() => undefined)
      .then(() => {
        const queuedConfirm = this.queuedConfirm;
        this.queued = null;
        this.queuedConfirm = 0;
        return this.scan(queuedConfirm);
      });
    return this.queued;
  }

  /**
   * Indexes uploads. Each `tmp` is a dot-file (invisible to scans) that is validated strictly, then moved to
   * `final` (whose relative path defines the id). All-or-nothing: an invalid file throws `InvalidAudioError`
   * before anything is placed or indexed. With `deferAggregates` the albums/artists are rebuilt later by
   * `Library.flushAggregates`, not here.
   */
  async indexUploads(items: { tmp: string; final: string }[], opts: { deferAggregates?: boolean } = {}): Promise<Track[]> {
    const addedAt = new Date().toISOString();
    const rows: TrackRow[] = [];
    for (const { tmp, final } of items) {
      const st = await stat(tmp);
      const f = { abs: tmp, rel: toRel(this.musicDir, final), size: st.size, mtimeMs: Math.floor(st.mtimeMs), birthMs: 0 };
      try {
        rows.push(await readTrack(f, addedAt, true, this.ffprobe));
      } catch (err) {
        throw new InvalidAudioError(`${basename(final)}: ${(err as Error).message}`);
      }
    }
    const placed: string[] = [];
    try {
      for (const { tmp, final } of items) {
        await place(tmp, final);
        placed.push(final);
      }
    } catch (err) {
      await Promise.all(placed.map((p) => rm(p, { force: true })));
      throw err;
    }
    await Promise.all(rows.map((r) => this.art.invalidate(r.id)));
    this.lib.upsertTracks(rows);
    // A caller adding many songs one by one (an import job) defers the rebuild and flushes it in batches.
    if (opts.deferAggregates) this.lib.markAggregatesDirty();
    else this.lib.rebuildAggregates();
    return rows.map(toTrack);
  }

  /**
   * Pairs songs whose file disappeared with indexed songs that have the same size, duration and type (a file
   * renamed or moved to another folder, or copied there in an earlier scan and deleted here now): old id -> new
   * id. Songs new in this scan are also paired with ids retired by an earlier scan (deleted, then put back). Only
   * unambiguous pairs count: one old id and one candidate per fingerprint.
   */
  private findMoves(missingIds: string[], fresh: TrackRow[]): Map<string, string> {
    const moves = new Map<string, string>();
    const fp = (r: Pick<TrackRow, "size" | "duration_ms" | "mime">) => `${r.size}:${r.duration_ms}:${r.mime}`;
    const missing = new Set(missingIds);
    const oldByFp = new Map<string, { row: TrackRow; ids: string[] }>();
    const oldRows = new Map<string, TrackRow>();
    for (const id of missingIds) {
      const row = this.lib.trackRow(id);
      if (!row) continue;
      oldRows.set(id, row);
      const g = oldByFp.get(fp(row));
      if (g) g.ids.push(id);
      else oldByFp.set(fp(row), { row, ids: [id] });
    }
    const targets = new Set<string>();
    for (const { row, ids } of oldByFp.values()) {
      if (ids.length !== 1) continue;
      const live = this.lib.trackIdsByFingerprint(row).filter((id) => !missing.has(id));
      if (live.length === 1) {
        moves.set(ids[0]!, live[0]!);
        targets.add(live[0]!);
      }
    }
    // Moved and retagged in one go (Picard, beets): new tags change the size, not the audio. Pair the rest with songs
    // new in this scan by duration, type, title and artist, again only when unambiguous.
    const loose = (r: Pick<TrackRow, "duration_ms" | "mime" | "title" | "artist">) =>
      `${r.duration_ms}:${r.mime}:${foldTag(r.title)}:${foldTag(r.artist)}`;
    const oldByLoose = new Map<string, string[]>();
    for (const [id, row] of oldRows) if (!moves.has(id)) oldByLoose.set(loose(row), [...(oldByLoose.get(loose(row)) ?? []), id]);
    const freshByLoose = new Map<string, TrackRow[]>();
    for (const r of fresh) if (!targets.has(r.id)) freshByLoose.set(loose(r), [...(freshByLoose.get(loose(r)) ?? []), r]);
    for (const [key, olds] of oldByLoose) {
      const news = freshByLoose.get(key);
      if (olds.length === 1 && news?.length === 1) {
        moves.set(olds[0]!, news[0]!.id);
        targets.add(news[0]!.id);
      }
    }
    // Deleted in an earlier scan and back now (under any path).
    const freshByFp = new Map<string, TrackRow[]>();
    for (const r of fresh) if (!targets.has(r.id)) freshByFp.set(fp(r), [...(freshByFp.get(fp(r)) ?? []), r]);
    for (const rows of freshByFp.values()) {
      if (rows.length !== 1) continue;
      const retired = this.lib.retiredIdsByFingerprint(rows[0]!);
      if (retired.length === 1 && this.lib.trackIdsByFingerprint(rows[0]!).length === 1)
        moves.set(retired[0]!, rows[0]!.id);
    }
    return moves;
  }

  private async run(confirmRemove: number): Promise<ScanResult> {
    const started = performance.now();
    const { files, unreadable } = await walk(this.musicDir);
    const known = this.lib.fileStates();
    const now = Date.now();

    const changed = files.filter((f) => {
      const k = known.get(f.rel);
      if (k) return !k.audioMetadata || k.size !== f.size || k.mtimeMs !== f.mtimeMs;
      return this.unreadable.get(f.rel) !== `${f.size}:${f.mtimeMs}`;
    });

    let added = 0;
    let failed = 0;
    let batch: TrackRow[] = [];
    /** Songs new to the index in this scan: candidates for files that moved. */
    const fresh: TrackRow[] = [];
    const flush = () => {
      // A file deleted (DELETE /api/tracks/:id) after it was parsed must not come back as a ghost row.
      const live = batch.filter((r) => existsSync(join(this.musicDir, r.path)));
      if (live.length) {
        const ids = new Set(this.lib.upsertTracks(live));
        added += ids.size;
        for (const r of live) if (ids.has(r.id)) fresh.push(r);
      }
      batch = [];
    };
    await pool(changed, PARSE_CONCURRENCY, async (f) => {
      // Best "date added" for a file we've never seen: its creation time (fallback mtime), never in the future.
      const created = f.birthMs > 0 ? f.birthMs : f.mtimeMs;
      try {
        const row = await readTrack(f, new Date(Math.min(created, now)).toISOString(), false, this.ffprobe);
        this.unreadable.delete(f.rel);
        const previous = known.get(f.rel);
        if (previous && (previous.size !== f.size || previous.mtimeMs !== f.mtimeMs)) await this.art.invalidate(row.id);
        batch.push(row);
        if (batch.length >= BATCH) flush();
      } catch (err) {
        failed++;
        this.unreadable.set(f.rel, `${f.size}:${f.mtimeMs}`);
        console.warn(`[scan] skipped ${f.rel}: ${(err as Error).message}`);
      }
    });
    flush();

    // Rows whose file is gone. Re-check existence so files uploaded during the walk aren't dropped, and keep
    // rows under directories that could not be read (e.g. an unmounted symlinked library).
    const present = new Set(files.map((f) => f.rel));
    const inUnreadable = (rel: string) => unreadable.some((d) => rel.startsWith(`${d}/`));
    const missing = [...known].filter(
      ([rel]) => !present.has(rel) && !inUnreadable(rel) && !existsSync(join(this.musicDir, rel)),
    );
    let moves = this.findMoves(
      missing.map(([, k]) => k.id),
      fresh,
    );
    // Whether to hold is decided on moves to songs new in this scan only. Pairing with a copy that was already
    // indexed (a backup folder) is a guess that only stands when the removal goes ahead: on an unmounted drive it
    // would move every song with an identical copy elsewhere, and its references would never come back.
    const freshIds = new Set(fresh.map((r) => r.id));
    const freshMoves = new Map([...moves].filter(([, to]) => freshIds.has(to)));
    const strictGone = missing.filter(([, k]) => !freshMoves.has(k.id));
    let gone = missing.filter(([, k]) => !moves.has(k.id));
    let held = 0;
    let heldFolders: string[] = [];
    let heldWithCopy = 0;
    if (
      (strictGone.length > REMOVE_WITHOUT_CONFIRM || (files.length === 0 && strictGone.length > 0)) &&
      confirmRemove < strictGone.length
    ) {
      console.warn(
        `[scan] ${strictGone.length} indexed songs are missing from ${this.musicDir}; keeping them (drive or folder ` +
          `not mounted?). Run POST /api/rescan?confirmRemove=${strictGone.length} to remove them.`,
      );
      // Paired with a copy that was already indexed: confirming would move them there, not remove them.
      heldWithCopy = strictGone.filter(([, k]) => moves.has(k.id)).length;
      moves = freshMoves;
      held = strictGone.length;
      heldFolders = foldersOf(strictGone.map(([rel]) => rel));
      gone = [];
    }
    this.lib.recordMoves(moves);
    const removedIds = [...gone.map(([, k]) => k.id), ...missing.map(([, k]) => k.id).filter((id) => moves.has(id))];
    this.lib.deleteTracks(removedIds);
    await Promise.all(removedIds.map((id) => this.art.invalidate(id)));

    this.lib.rebuildAggregates();
    const result: ScanResult = { added, removed: gone.length, total: this.lib.trackCount() };
    if (held) {
      result.held = held;
      result.heldFolders = heldFolders;
      if (heldWithCopy) result.heldWithCopy = heldWithCopy;
    }
    this.lastHeld = held;
    this.lastHeldFolders = heldFolders;
    this.lastHeldWithCopy = heldWithCopy;
    this.lib.setMeta(HELD_META, { count: held, folders: heldFolders, withCopy: heldWithCopy });
    const ms = Math.round(performance.now() - started);
    console.log(
      `[scan] ${files.length} files, ${changed.length} parsed, +${added} -${gone.length}` +
        `${moves.size ? `, ${moves.size} moved` : ""}${held ? `, ${held} held` : ""}` +
        `${failed ? `, ${failed} unreadable` : ""}, ${result.total} tracks in ${ms}ms`,
    );
    return result;
  }
}
