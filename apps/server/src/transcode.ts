/**
 * On-demand transcoding for `GET /api/tracks/:id/stream?kbps=96|160|256`.
 *
 * A lossless source, or a lossy one whose bitrate is more than 15% above the target, is converted to AAC-LC in
 * `.m4a` (+faststart) with ffmpeg, once, into a cache under DATA_DIR/transcode; the cached file is then served
 * by the normal range-capable file path, so seeking works. Everything else is served as is.
 *
 * - at most `concurrency` ffmpeg jobs run at once; parallel requests for one (track, quality) share one job
 * - at most `maxQueue` jobs wait for a slot (a request beyond that is served the original at once, without marking
 *   the song as failed); a job nobody waits for any more (every request that wanted it hung up) is dropped before it
 *   starts, and one that already runs is finished, since the copy is cached for the next request
 * - ffmpeg runs at low priority (`nice -n 10`, 2 threads) and may only read a plain file (`-protocol_whitelist file`)
 * - output goes to a temp name and is renamed on success, so a crash never leaves a half file that looks done
 * - the cache name carries the source file's size and mtime, so an edited file never serves a stale transcode
 * - the cache is trimmed least-recently-used first above `cacheBytes` (access time kept in the file's atime;
 *   the mtime stays put, because it is part of the served ETag)
 */
import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { readdir, rename, rm, stat, utimes } from "node:fs/promises";
import { join } from "node:path";

/** The qualities a client may ask for (kbps). Other values snap down to the nearest one (min 96). */
export const KBPS_TIERS = [96, 160, 256] as const;
/** A lossy source this much above the target is converted; closer than that, re-encoding only loses quality. */
export const SKIP_MARGIN = 1.15;

export type Source = { bitrate: number | null; lossless: boolean; size: number; durationMs: number; channels?: number | null; force?: boolean };
export type Decision = { transcode: boolean; kbps: number };

/** Largest tier at or below `kbps` (96 when lower). */
export function snapKbps(kbps: number): number {
  let out: number = KBPS_TIERS[0];
  for (const t of KBPS_TIERS) if (kbps >= t) out = t;
  return out;
}

/** Bitrate the file really has: the tag/stream value, else size over duration. null when neither is known. */
export function sourceKbps(s: Source): number | null {
  if (s.bitrate && s.bitrate > 0) return s.bitrate;
  if (s.durationMs > 0 && s.size > 0) return Math.round((s.size * 8) / s.durationMs);
  return null;
}

/** Whether a source needs converting to reach `kbps`; false keeps the original (also when its bitrate is unknown). */
export function decide(s: Source, kbps: number): Decision {
  const target = snapKbps(kbps);
  if (s.force || (s.channels ?? 0) > 2 || s.lossless) return { transcode: true, kbps: target };
  const have = sourceKbps(s);
  return { transcode: have !== null && have > target * SKIP_MARGIN, kbps: target };
}

export type TranscodeOptions = {
  dir: string;
  ffmpeg: string;
  cacheBytes: number;
  concurrency: number;
  /** Jobs allowed to wait for a free slot (default 32); beyond that `get` answers null. */
  maxQueue?: number;
  /** Runs ffmpeg; replaced in tests. Resolves with the exit code and the end of stderr. */
  run?: (args: string[]) => Promise<{ code: number; stderr: string }>;
  timeoutMs?: number;
};

const DEFAULT_TIMEOUT_MS = 10 * 60_000;
export const DEFAULT_MAX_QUEUE = 32;
/** ffmpeg threads per job: a transcode must not take a whole small box, and AAC encoding is single threaded anyway. */
const FFMPEG_THREADS = "2";
/** Low priority, so playback of the rest of the library, the scanner and the API stay responsive while a job runs. */
const NICE = Bun.which("nice");
/** After a failed conversion the original is served for this long without trying again. */
const FAILURE_BACKOFF_MS = 60_000;

async function runFfmpeg(cmd: string, args: string[], timeoutMs: number): Promise<{ code: number; stderr: string }> {
  const proc = Bun.spawn(NICE ? [NICE, "-n", "10", cmd, ...args] : [cmd, ...args], { stdout: "ignore", stderr: "pipe", stdin: "ignore" });
  const timer = setTimeout(() => proc.kill("SIGKILL"), timeoutMs);
  try {
    const [stderr, code] = await Promise.all([new Response(proc.stderr).text(), proc.exited]);
    return { code, stderr: stderr.slice(-2000) };
  } finally {
    clearTimeout(timer);
  }
}

/** A conversion in flight (or queued); `refs` = requests waiting on it. */
type Job = { promise: Promise<string | null>; refs: number; started: boolean; cancel: () => void };
/** What a queued job leaves in the line: its turn, and how to leave the line. */
type Waiter = { go: () => void; leave: () => void };

export class Transcoder {
  private readonly jobs = new Map<string, Job>();
  private readonly failed = new Map<string, number>();
  private readonly waiting: Waiter[] = [];
  private active = 0;
  /** Highest number of ffmpeg processes alive at once (tests assert the cap). */
  peakActive = 0;
  /** ffmpeg processes started (tests assert sharing and cache hits). */
  started = 0;
  private trimming: Promise<void> | null = null;

  constructor(private readonly o: TranscodeOptions) {
    mkdirSync(o.dir, { recursive: true });
    // Half-written files of a run that was killed.
    for (const name of readdirSync(o.dir)) if (name.endsWith(".tmp")) rmSync(join(o.dir, name), { force: true });
    void this.trim(null);
  }

  private name(id: string, kbps: number, src: { size: number; mtimeMs: number }, stereo: boolean): string {
    return `${id}-${kbps}-${stereo ? "stereo-v3" : "aac"}-${src.size.toString(36)}-${Math.floor(src.mtimeMs).toString(36)}.m4a`;
  }

  /** Jobs waiting for a slot right now (tests assert the cap). */
  get queued(): number {
    return this.waiting.length;
  }

  /** Runs `fn` in a slot; `cancel` before the turn comes drops it (resolves `null`, `fn` never runs). */
  private slot<T>(fn: () => Promise<T>, job: { started: boolean; cancel: () => void }): Promise<T | null> {
    const run = async (): Promise<T> => {
      job.started = true;
      this.peakActive = Math.max(this.peakActive, this.active);
      try {
        return await fn();
      } finally {
        const next = this.waiting.shift();
        if (next) next.go(); // the slot passes straight to the next waiter
        else this.active--;
      }
    };
    if (this.active < this.o.concurrency) {
      this.active++;
      return run();
    }
    return new Promise<T | null>((resolve) => {
      const waiter: Waiter = {
        go: () => void run().then(resolve, () => resolve(null)),
        leave: () => resolve(null),
      };
      job.cancel = () => {
        const at = this.waiting.indexOf(waiter);
        if (at < 0) return; // already running: it finishes
        this.waiting.splice(at, 1);
        waiter.leave();
      };
      this.waiting.push(waiter);
    });
  }

  /**
   * `signal` aborting (the client hung up) stops waiting; the last one to leave a job that hasn't started drops it. A caller
   * with no signal never leaves, but it still counts: without its ref, the others hanging up would drop a queued job it waits on.
   */
  private join(job: Job, signal?: AbortSignal): Promise<string | null> {
    if (!signal) {
      job.refs++;
      return job.promise.finally(() => {
        job.refs--;
      });
    }
    job.refs++;
    return new Promise((resolve) => {
      let left = false;
      const leave = () => {
        if (left) return;
        left = true;
        if (--job.refs === 0 && !job.started) job.cancel();
        resolve(null);
      };
      if (signal.aborted) return leave();
      signal.addEventListener("abort", leave, { once: true });
      void job.promise.then((v) => {
        signal.removeEventListener("abort", leave);
        if (!left) {
          left = true;
          job.refs--;
          resolve(v);
        }
      });
    });
  }

  /**
   * Path of the transcoded copy of `src` at `kbps`, converting it first when there is none. null when it could not
   * be made (ffmpeg missing or failed, the queue full, or `signal` aborted).
   */
  async get(id: string, srcPath: string, kbps: number, rate: number | null = null, signal?: AbortSignal, stereo = false): Promise<string | null> {
    let st;
    try {
      st = await stat(srcPath);
    } catch {
      return null;
    }
    const name = this.name(id, kbps, st, stereo);
    const out = join(this.o.dir, name);
    try {
      const hit = await stat(out);
      await utimes(out, new Date(), hit.mtime); // atime = last use; mtime stays (it is part of the ETag)
      return out;
    } catch {
      // not cached
    }
    const key = name;
    const running = this.jobs.get(key);
    if (running) return this.join(running, signal);
    const failedAt = this.failed.get(key);
    if (failedAt !== undefined && Date.now() - failedAt < FAILURE_BACKOFF_MS) return null;
    // Full line: the original now (no backoff: the song is fine, the server is just busy).
    if (this.active >= this.o.concurrency && this.waiting.length >= (this.o.maxQueue ?? DEFAULT_MAX_QUEUE)) return null;
    const job: Job = { promise: null as unknown as Promise<string | null>, refs: 0, started: false, cancel: () => {} };
    job.promise = this.slot(() => this.convert(id, srcPath, kbps, rate, out, key, stereo), job).finally(() => this.jobs.delete(key));
    this.jobs.set(key, job);
    return this.join(job, signal);
  }

  private async convert(id: string, src: string, kbps: number, rate: number | null, out: string, key: string, stereo: boolean): Promise<string | null> {
    const tmp = join(this.o.dir, `.${randomUUID()}.tmp`);
    const args = [
      "-nostdin", "-v", "error", "-y", "-threads", FFMPEG_THREADS,
      // The source is a file on disk: nothing in the file may make ffmpeg open a URL (an HLS/concat playlist, a data: URI).
      "-protocol_whitelist", "file", "-i", src,
      "-map", "0:a:0", "-vn", "-map_metadata", "0",
      // Normalize the downmix matrix and leave headroom for peaks added by AAC encoding.
      ...(stereo ? ["-af", "aresample=ochl=stereo:rematrix_maxval=1,volume=-3dB", "-ac", "2"] : []),
      "-c:a", "aac", "-profile:a", "aac_low", "-b:a", `${kbps}k`,
      // hi-res masters: AAC at 96 kHz is wasted bytes and some phones refuse it
      ...(rate && rate > 48000 ? ["-ar", "48000"] : []),
      "-movflags", "+faststart", "-f", "ipod", tmp,
    ];
    this.started++;
    try {
      const run = this.o.run ?? ((a: string[]) => runFfmpeg(this.o.ffmpeg, a, this.o.timeoutMs ?? DEFAULT_TIMEOUT_MS));
      const r = await run(args);
      if (r.code !== 0) throw new Error(`ffmpeg exited ${r.code}: ${r.stderr.trim().split("\n").at(-1) ?? ""}`);
      await rename(tmp, out);
      // Older copies of this song/quality (the file changed since) are dead weight.
      const prefix = `${id}-${kbps}-${stereo ? "stereo-v3" : "aac"}-`;
      for (const n of await readdir(this.o.dir)) if (n.startsWith(prefix) && join(this.o.dir, n) !== out) await rm(join(this.o.dir, n), { force: true });
      void this.trim(out);
      return out;
    } catch (err) {
      await rm(tmp, { force: true }).catch(() => undefined);
      this.failed.set(key, Date.now());
      console.warn(`[transcode] ${id} at ${kbps} kbps failed: ${(err as Error).message}`);
      return null;
    }
  }

  /** Drops every cached copy of a song (it was deleted). */
  async forget(id: string): Promise<void> {
    try {
      for (const n of await readdir(this.o.dir)) if (n.startsWith(`${id}-`)) await rm(join(this.o.dir, n), { force: true });
    } catch {
      // cache dir gone: nothing to forget
    }
  }

  /** Total bytes of finished copies. */
  usedBytes(): number {
    let sum = 0;
    for (const n of readdirSync(this.o.dir)) if (n.endsWith(".m4a")) sum += statSync(join(this.o.dir, n)).size;
    return sum;
  }

  /** Deletes least-recently-used copies until the cache fits; `keep` (the one just made) is never deleted. */
  trim(keep: string | null): Promise<void> {
    this.trimming = (this.trimming ?? Promise.resolve()).then(async () => {
      try {
        const files: { path: string; size: number; used: number }[] = [];
        for (const n of await readdir(this.o.dir)) {
          if (!n.endsWith(".m4a")) continue;
          const path = join(this.o.dir, n);
          const st = await stat(path).catch(() => null);
          if (st) files.push({ path, size: st.size, used: Math.max(st.atimeMs, st.mtimeMs) });
        }
        let total = files.reduce((n, f) => n + f.size, 0);
        for (const f of files.sort((a, b) => a.used - b.used)) {
          if (total <= this.o.cacheBytes) break;
          if (f.path === keep) continue;
          await rm(f.path, { force: true });
          total -= f.size;
        }
      } catch (err) {
        console.warn(`[transcode] cache trim failed: ${(err as Error).message}`);
      }
    });
    return this.trimming;
  }
}
