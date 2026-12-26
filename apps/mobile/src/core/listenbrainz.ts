import { t } from '@/i18n';

/**
 * ListenBrainz (listenbrainz.org) client: request shapes and the offline listen queue, with no React Native imports
 * so the logic is unit-tested on its own (test/listenbrainz.test.ts). Wired to the player, storage and app state in
 * listenbrainz-sync.ts.
 *
 * API: https://listenbrainz.readthedocs.io/en/latest/users/api/core.html, JSON: …/users/json.html.
 */

export const LB_API = 'https://api.listenbrainz.org';
export const LB_TOKEN_URL = 'https://listenbrainz.org/settings/';

/** Listens kept while they can't be sent; the oldest go first past this. */
export const MAX_QUEUE = 1000;
/** Listens per `import` request (the API takes up to 1000). */
export const MAX_BATCH = 100;
/** The API's earliest accepted `listened_at` (LISTEN_MINIMUM_TS). */
const MIN_LISTENED_AT = 1033430400;
/** The API's per-listen limit (MAX_LISTEN_SIZE) in bytes; kept well under. */
const MAX_LISTEN_BYTES = 9000;
/** Wait after a 429 that doesn't say how long (browsers only see headers the API exposes). */
const DEFAULT_BACKOFF_S = 60;
const MAX_BACKOFF_S = 3600;

const PLAYER = 'Blednify';

export type TrackMetadata = {
  artist_name: string;
  track_name: string;
  release_name?: string;
  additional_info: {
    duration_ms?: number;
    media_player: string;
    submission_client: string;
    submission_client_version?: string;
  };
};

export type Listen = { listened_at?: number; track_metadata: TrackMetadata };
export type ListenType = 'single' | 'playing_now' | 'import';

/** A listen waiting to be sent. `id` tells two plays of the same song at the same second apart. */
export type QueuedListen = { id: string; listened_at: number; track_metadata: TrackMetadata };

type TrackInfo = { title: string; artist: string; album: string; durationMs: number };

const PLACEHOLDER = /^unknown (artist|album|title)$/i;
const clean = (s: string | null | undefined): string => {
  const v = (s ?? '').replace(/\s+/g, ' ').trim();
  return PLACEHOLDER.test(v) ? '' : v;
};

/**
 * What ListenBrainz is told about a song, or null when it can't be a listen: the API needs an artist and a title, and
 * the app's "Unknown Artist" placeholders aren't real names.
 */
export function trackMetadata(t: TrackInfo, clientVersion: string | null): TrackMetadata | null {
  const artist = clean(t.artist);
  const title = clean(t.title);
  if (!artist || !title) return null;
  const album = clean(t.album);
  const meta: TrackMetadata = {
    artist_name: artist,
    track_name: title,
    ...(album ? { release_name: album } : null),
    additional_info: {
      ...(t.durationMs > 0 ? { duration_ms: Math.round(t.durationMs) } : null),
      media_player: PLAYER,
      submission_client: PLAYER,
      ...(clientVersion ? { submission_client_version: clientVersion } : null),
    },
  };
  return JSON.stringify(meta).length <= MAX_LISTEN_BYTES ? meta : null;
}

/** Request body for POST /1/submit-listens. `playing_now` has no timestamp; the others need one per listen. */
export function submitBody(type: ListenType, listens: readonly Listen[]): { listen_type: ListenType; payload: Listen[] } {
  return {
    listen_type: type,
    payload: listens.map((l) =>
      type === 'playing_now' ? { track_metadata: l.track_metadata } : { listened_at: l.listened_at, track_metadata: l.track_metadata },
    ),
  };
}

/** Appends a listen, dropping the oldest past MAX_QUEUE. Listens from before the API's minimum are skipped. */
export function enqueue(queue: readonly QueuedListen[], listen: QueuedListen): QueuedListen[] {
  if (!(listen.listened_at >= MIN_LISTENED_AT)) return [...queue];
  return [...queue, listen].slice(-MAX_QUEUE);
}

/** The saved account (a JSON string in the secret store): both the token and the user name are needed. */
export function parseAccount(raw: string | null | undefined): { token: string; user: string } | null {
  try {
    const v = JSON.parse(raw ?? 'null') as { token?: string; user?: string } | null;
    return v?.token && v.user ? { token: v.token, user: v.user } : null;
  } catch {
    return null;
  }
}

/** The saved queue (a JSON string); anything unreadable is an empty queue. */
export function parseQueue(raw: string | null | undefined): QueuedListen[] {
  try {
    const v = JSON.parse(raw ?? '[]') as unknown;
    return Array.isArray(v) ? (v as QueuedListen[]) : [];
  } catch {
    return [];
  }
}

/**
 * The listen for a song that counted as played. ListenBrainz wants the START time: `startedAt` is when the player
 * announced this very song (`null`, or another song's start, falls back to `now`). The id is local only (it lets a
 * retry find the listen again) and unique per play.
 */
export function queuedListen(meta: TrackMetadata, startedAt: number | null, now: number, random: number = Math.random()): QueuedListen {
  const at = startedAt ?? now;
  return { id: `${at.toString(36)}-${random.toString(36).slice(2, 8)}`, listened_at: Math.floor(at / 1000), track_metadata: meta };
}

export type LbFetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<Response>;

const headers = (token: string, extra: Record<string, string> | undefined, json: boolean): Record<string, string> => ({
  Authorization: `Token ${token}`,
  ...(json ? { 'Content-Type': 'application/json' } : null),
  ...extra,
});

export type TokenCheck = { valid: true; user: string } | { valid: false };

/** GET /1/validate-token. Throws when ListenBrainz can't be reached or answers with an error. */
export async function validateToken(token: string, fetchFn: LbFetch, extraHeaders?: Record<string, string>): Promise<TokenCheck> {
  const res = await fetchFn(`${LB_API}/1/validate-token`, { method: 'GET', headers: headers(token.trim(), extraHeaders, false) });
  if (res.status === 401) return { valid: false };
  if (!res.ok) throw new Error(t('ListenBrainz answered {status}', { status: res.status }));
  const body = (await res.json()) as { valid?: boolean; user_name?: string };
  return body.valid && body.user_name ? { valid: true, user: body.user_name } : { valid: false };
}

/** Seconds to wait before the next request, from the rate-limit headers; 0 when there's no need to. */
export function rateLimitWait(res: Response): number {
  const resetIn = Number(res.headers.get('X-RateLimit-Reset-In'));
  const remaining = res.headers.get('X-RateLimit-Remaining');
  const wait = Number.isFinite(resetIn) && resetIn > 0 ? Math.min(Math.ceil(resetIn), MAX_BACKOFF_S) : 0;
  if (res.status === 429) return wait || DEFAULT_BACKOFF_S;
  return remaining !== null && Number(remaining) <= 0 ? wait : 0;
}

/** POST /1/submit-listens. Resolves to the response; throws only when the request didn't get one. */
export function submitListens(
  token: string,
  type: ListenType,
  listens: readonly Listen[],
  fetchFn: LbFetch,
  extraHeaders?: Record<string, string>,
): Promise<Response> {
  return fetchFn(`${LB_API}/1/submit-listens`, {
    method: 'POST',
    headers: headers(token, extraHeaders, true),
    body: JSON.stringify(submitBody(type, listens)),
  });
}

export type QueueStore = { read(): QueuedListen[]; write(q: QueuedListen[]): void };

export type FlushDeps = {
  token: string;
  store: QueueStore;
  fetch: LbFetch;
  /** Milliseconds since the epoch. */
  now(): number;
  /** Don't send before this time (ms); persisted by the caller across flushes. */
  blockedUntil: number;
  extraHeaders?: Record<string, string>;
  /** Asked before each request after the first: false when the account was switched or turned off meanwhile. */
  stillActive?(): boolean;
};

export type FlushResult = {
  sent: number;
  dropped: number;
  /** Why it stopped before the queue was empty. */
  stopped: null | 'inactive' | 'rate-limited' | 'unauthorized' | 'unreachable' | 'server-error';
  /** The new "don't send before" time (ms). */
  blockedUntil: number;
};

/**
 * Sends the queued listens oldest first, MAX_BATCH per request (`single` when only one is due, else `import`).
 * - 200: sent, removed from the queue.
 * - 400 (bad data): the batch is halved until the one listen the API refuses is found, and that one is dropped.
 * - 401: the token was revoked; everything stays queued.
 * - 429 or no requests left in the window: waits for the window to reset (`blockedUntil`), queue kept.
 * - no answer or 5xx: stops, queue kept, tried again on the next flush.
 * The queue is re-read after each request, so listens added meanwhile aren't lost.
 */
export async function flushQueue(d: FlushDeps): Promise<FlushResult> {
  const r: FlushResult = { sent: 0, dropped: 0, stopped: null, blockedUntil: d.blockedUntil };
  if (d.now() < d.blockedUntil) return { ...r, stopped: 'rate-limited' };
  let size = MAX_BATCH;
  for (let first = true; ; first = false) {
    if (!first && d.stillActive && !d.stillActive()) return { ...r, stopped: 'inactive' };
    const batch = d.store.read().slice(0, size);
    if (!batch.length) return r;
    let res: Response;
    try {
      res = await submitListens(d.token, batch.length === 1 ? 'single' : 'import', batch, d.fetch, d.extraHeaders);
    } catch {
      return { ...r, stopped: 'unreachable' };
    }
    const wait = rateLimitWait(res);
    if (wait) r.blockedUntil = d.now() + wait * 1000;
    if (res.ok || (res.status === 400 && batch.length === 1)) {
      const done = new Set(batch.map((l) => l.id));
      d.store.write(d.store.read().filter((l) => !done.has(l.id)));
      if (res.ok) r.sent += batch.length;
      else {
        r.dropped += 1;
        size = MAX_BATCH;
      }
    } else if (res.status === 400) {
      size = Math.ceil(batch.length / 2); // the same listens again, in smaller pieces
    } else if (res.status === 401 || res.status === 403) return { ...r, stopped: 'unauthorized' };
    else if (res.status === 429) return { ...r, stopped: 'rate-limited' };
    else return { ...r, stopped: 'server-error' };
    if (wait) return { ...r, stopped: d.store.read().length ? 'rate-limited' : null };
  }
}
