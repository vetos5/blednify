/**
 * Playback engine.
 *
 * One long-lived native `AudioPlaylist` (ExoPlayer playlist on Android, AVQueuePlayer on iOS) holds a
 * small window over the JS queue: [previous?, current, WINDOW_MIN..WINDOW_AHEAD upcoming]. Native
 * pre-buffers the next track and transitions gaplessly, and lock-screen / notification next/previous work
 * natively even while JS is throttled: when JS gets to run after an advance, native still holds at least
 * WINDOW_MIN - 1 upcoming tracks. Each advance tops the window back up (`syncWindow`), a slot whose source
 * changed (a download landed) is replaced on its own, and already-played slots are trimmed now and then.
 * The JS queue (`entries`) stays authoritative. With repeat-all the upcoming slots wrap to the queue's start.
 * The slot behind the current one is kept equal to what the in-app Previous plays (after a shuffle or reorder it
 * is replaced in place), so native previous lands in the same place; a native previous onto a stale slot is
 * redirected in `onNativeIndex`, and so is a native advance into a slot from before the current song once repeat-all
 * is off (a wrap the background deferral left). While the phone is offline the window chains only songs that play
 * without the network (`offlineOnly`), so native doesn't fail into each streamed one, and Previous (in-app and the
 * slot behind) steps back over streamed songs the same way; every forward move (Next, a song ending, an error skip,
 * a native redirect) uses the same `nextIndexIn`, so none lands on a streamed song. The redirect rules and both index
 * steps are pure in `window.ts`; when the phone counts as offline, and when it is back, is decided in `reach.ts`
 * (a LAN server is asked directly with GET /api/health, since the phone's network state can't speak for it).
 *
 * IMPORTANT (Android): expo-audio's Media3 lock-screen session must not observe playlist edits (the
 * notification's MediaController then crashed the app with "Invalid PlayerInfo update"). So auto-advance never
 * edits the native playlist, and every edit is one `editPlaylist` call: the patched native side points the
 * session away from the player, applies all edits and points it back, in a single main-thread task. Media keys
 * and notification buttons are main-thread tasks too, so none can land mid-edit and be refused, and the session
 * itself is never torn down (doing that per edit dropped or misrouted lock-screen "next" presses).
 * In the background only edits needed to keep playback going (topping up a window that is running low)
 * are made; the rest wait for the foreground (`windowDirty`).
 *
 * Skips native can't serve itself (next on the last loaded slot, previous on the first) come back as a
 * `remoteSkip` event and are handled like the in-app buttons.
 */
import {
  addRemoteSeekListener,
  addRemoteTransportListener,
  addRemoteSkipListener,
  createAudioPlaylist,
  detachUsbForExternalOutput,
  editPlaylist,
  requestNotificationPermissionsAsync,
  setAudioModeAsync,
  setCrossfadePlan,
  setItemGains,
  setRoomControls,
  setSeekRelay,
  setSoundConfig,
  type AudioMetadata,
  type AudioPlaylist,
  type AudioPlaylistStatus,
  type PlaylistEdit,
} from './audio';
import { castMedia, castStore, MEDIA, nativeCast, setCastVolume, type CastDevice, type CastMedia } from './cast';
import { castHandoff, castPhase, castPosition, findCastable, shownCastState, skippedNotice, UncastableError, type CastClock } from './cast-pure';
import { randomUUID } from 'expo-crypto';
import { addNetworkStateListener, getNetworkStateAsync } from 'expo-network';
import { AppState, Platform } from 'react-native';

import { apiGet, queryString, type ApiAlbum, type ApiArtist, type ApiPage, type ApiTrack } from '../api';
import { networkStreamUrl, networkUnavailable } from '../sources/runtime';
import { authHeadersFor } from '../auth';
import { libIndex } from '../lib-index';
import { currentRequestUrl, onServerRouteChange, onServerRouteSettled, serverConnectionFailed, serverRequestUrl, waitForServerRoute } from '../server-route';
import { fetchLocalLibrary, recordRecent } from '../library';
import { localPlayCounts, localLikedKeys, noteListening, notePlay, playThresholdMs } from '../stats';
import { lbNowPlaying, lbPlayed } from '../listenbrainz-sync';
import { reportNowPlaying, reportPlayed, reportProgress } from '../remote-sync';
import { isLocalHost } from '../hosts';
import { queryClient } from '../query-client';
import { getServerBase, kv, settingsStore } from '../settings';
import type { RoomAction } from '../rooms/rooms-pure';
import { watchNetKind } from '../net-kind';
import { gainForQueue } from '../normalize-pure';
import { createGainLookup, preampDb } from './normalise';
import { currentStreamKbps, onNetKindChange } from '../stream-quality';
import { predictServed, seekBlockedOnConverted, seekRelayItem, streamStartMs, uriKbps, withTimeOffset, type SeekRelayItem } from '../stream-quality-pure';
import { flavorStore, subsonicSeeksByOffset } from '../subsonic-flavor';
import { soundStore } from '../sound';
import { bitPerfectUsbFormats } from '../audio-caps';
import { hasUsbSound, publishUsbReport, usbReportStore } from '../usb-sound';
import { mayUseUsb, releasePhoneForCast, usbOnLocalOutput, type UsbReport } from '../usb-sound-pure';
import { DEFAULT_SOUND, planCrossfade } from '../sound-pure';
import { identityOfSettings } from '../server-identity';
import { currentCtx, fromApiTrack, fromStorable, playsOffline, resolveTrack } from '../tracks';
import type { AppTrack, PlayerState, RepeatMode } from '../types';
import { artistKey, errorMessage, shuffled } from '../util';
import { autoplayWanted, planAutoplay, promoteAuto, restoredAutoFrom, shuffleChosen } from './autoplay';
import { lockArtwork, prefetchLockArtwork } from './lock-art';
import { fromRow, toRow, type QueueRow } from './queue-rows';
import { armSleep, chainsNext, extendSleep, sleepStep, songEndAction, type SleepTimer } from './sleep';
import { soundConfig, soundKey } from './sound-config';
import { playerStore, progressStore, sleepStore } from './store';
import { setFadeGain } from './volume';
import { errorPlan, loadWindowMs, parksUntilServerAnswers, publishedPlayState, retrySeekMs, stallAction, statusSetsPosition } from './stall';
import { backOnlineVerdict, LAN_REPROBE_MS, offlineVerdict, PROBE_TIMEOUT_MS, probePath, probeRetriesNow, RETRY_PROBE_MS, type NetState } from './reach';
import { nextIndexIn, planTail, planWindow, prevIndexIn, resolveNativeMove, WINDOW_AHEAD, type Slot as WindowSlot } from './window';

type Entry = { uid: number; track: AppTrack };
/**
 * Android adds `error: { message, code }` to playlist status events; it is not in the public type. The web
 * player sends `error` as a string and flags connection failures with `network`.
 */
type NativeStatus = AudioPlaylistStatus & { error?: unknown; network?: boolean; usb?: UsbReport; mix?: MixTail };
/** The song a crossfade is fading out, played by native's second player (patched expo-audio, sound/Crossfader.kt). Seconds. */
type MixTail = { uri: string; position: number; duration: number };

const UPDATE_INTERVAL_MS = 250;
const RESTART_THRESHOLD_MS = 3_000;
const RECENT_AFTER_MS = 3_000;
const LOAD_TIMEOUT_MS = 20_000;
/**
 * A play or load that hasn't started playing after this long is retried once, quietly, in a fresh native player
 * (see `armWatchdog`); LOAD_TIMEOUT_MS applies after that.
 */
const STALL_MS = 8_000;
/** A first-time conversion on the Blednify server answers only when ffmpeg is done; the server's own limit is longer. */
const CONVERT_LOAD_MS = 45_000;
const MAX_ERROR_STREAK = 3;
// Song time, so slow playback writes less and fast playback stays accurate. Allow jitter in the 250 ms ticks.
const POSITION_SAVE_MS = 900;
/** Retry delays after a connection error; the last one repeats until NETWORK_GIVE_UP_MS has passed. */
const NETWORK_RETRY_MS = [2_000, 4_000, 8_000, 15_000, 30_000];
const NETWORK_GIVE_UP_MS = 10 * 60_000;
/** Media3 PlaybackException codes for a connection that failed or timed out (not 4xx/5xx or bad files). */
const NETWORK_ERROR_CODES = new Set([2000, 2001, 2002]);
/**
 * HTTP statuses that say "try again" rather than "this track is broken": a proxy or tunnel that lost the server
 * (Cloudflare answers 502/530 while its tunnel reconnects), an overloaded server, a timeout.
 */
const isTransientHttpStatus = (status: number) =>
  status === 408 || status === 429 || status === 502 || status === 503 || status === 504 || (status >= 520 && status <= 530);
/** How long status events reporting the pre-seek position are ignored while a seek settles. */
const SEEK_SETTLE_MS = 6_000;
const SEEK_TOLERANCE_MS = 1_500;
/** Compact rows (see queue-rows.ts). */
const QUEUE_KEY = 'player.queue.v2';
/** Full track JSON, written before v2; migrated on first restore. */
const LEGACY_QUEUE_KEY = 'player.queue.v1';
/** The queue is saved this long after the last edit (at most QUEUE_SAVE_MAX_WAIT_MS after the first). */
const QUEUE_SAVE_DEBOUNCE_MS = 1_500;
const QUEUE_SAVE_MAX_WAIT_MS = 10_000;
const STATE_KEY = 'player.state.v1';
const POSITION_KEY = 'player.position.v1';

// --- Queue (authoritative) -------------------------------------------------------------------

let uidSeq = 0;
const toEntry = (track: AppTrack): Entry => ({ uid: ++uidSeq, track });

let entries: Entry[] = [];
const CAST_RESUME = 'player.cast.resume';
let casting: CastSession | undefined;
let castWork = Promise.resolve();
let retryCastNetwork: { remove(): void } | undefined;
let roomDispatch: ((action: RoomAction) => void) | undefined;
let roomRate = 1;
/** Unshuffled order; restored when shuffle is turned off. Same Entry objects as `entries`. */
let original: Entry[] = [];
let index = -1;
/**
 * Autoplay songs are `entries[autoFrom..]`, and the same Entry objects in the same order end `original` (see
 * autoplay.ts): shuffle, "Play next" and "Add to queue" only ever touch what comes before them, and a song that starts
 * playing stops being one (`promoteAuto`, in `publishQueue`/`publishIndex`).
 */
let autoFrom = 0;

// --- Native window ---------------------------------------------------------------------------

let nat: AudioPlaylist | null = null;
let natSub: { remove(): void } | null = null;
let natSkipSub: { remove(): void } | null = null;
let natTransportSub: { remove(): void } | null = null;
let natSeekSub: { remove(): void } | null = null;
/** Entry uid and loaded URI per native slot (URIs change when a download lands or the server moves). */
let natUids: number[] = [];
let natUris: string[] = [];
let natCur = -1;
/**
 * Native slot a JS-initiated skip is waiting for. Until native reports it, status events still describe the
 * previous song (its position especially), and publishing them would flash the old position on the new song.
 */
let advancingTo: { ci: number; until: number } | null = null;
/** Native holds the current entry and can be played without a reload. */
let natReady = false;
/** The native player must be recreated before the next load (see `onPlaybackError`). */
let natBroken = false;
/** Ignore status events until the one emitted by `clear()` (trackCount 0) arrives. */
let awaitingClear = false;
let lockActive = false;
/** The native upcoming window differs from the queue; re-sync when it is safe (foreground). */
let windowDirty = false;
/** The phone is offline: the native window chains only songs that play without the network (see `desiredTail`). */
let offlineOnly = false;
// Window sizes (WINDOW_AHEAD, WINDOW_MIN, KEEP_BEHIND, TRIM_BEHIND) and the edit planning live in window.ts.

// --- Playback intent / bookkeeping -----------------------------------------------------------

let wantPlay = false;
let pendingSeekMs: number | null = null;
/** Target of the latest seek; progress holds there until native reports arriving (or the guard expires). */
let seekGuard: { ms: number; until: number } | null = null;
let curLoaded = false;
/**
 * Where the current song's stream starts in the song (ms): 0 for a stream that begins at the start, the second the
 * song was seeked to when a converted Navidrome stream was (re)loaded at that `timeOffset`. Native's clock counts from
 * the stream's start, so the song's position is this plus native's (`absMs`); `progressStore`, the saved position, scrobbles
 * and `pendingSeekMs` always speak in song time.
 */
let streamOffsetMs = 0;
/** The deferred seek to the place a reload or retry was heading for (`pendingSeekMs`) is under way on a loaded song. */
let seekInFlight = false;
/** Native has reported playing (loaded) since the last load or play; until then the watchdog runs. */
let started = false;
/** Playback errors since native last played; the second one recreates the player (see `onPlaybackError`). */
let errorsSincePlaying = 0;
/** Entry whose stalled start already got its quiet retry in a fresh player. */
let quietRetryUid: number | null = null;
let watchdog: ReturnType<typeof setTimeout> | null = null;
let errorStreak = 0;
let lastCommandAt = 0;
let listenedMs = 0;
let lastTimeS = 0;
let recorded = false;
/** Listening stats: time heard of the current song (wall-clock bounded, see `onStatus`), and whether it counted as a play. */
let heardMs = 0;
let counted = false;
/** The current song was reported to a Subsonic or Jellyfin server as now playing. */
let announced = false;
let lastStatusAt = 0;
let lastSavedPositionMs: number | undefined;
/** Position and length of the song at `index`. `progressStore` shows the same, except while `tail` is shown instead. */
let own = { positionMs: 0, durationMs: 0 };
/**
 * A crossfade moves native (and `index`) to the next song when the mix starts, up to 12 s before the song on screen is
 * over. Until it is, the app goes on showing that song: this is it (null: the screen shows `index`).
 */
let tail: { uid: number; uri: string; positionMs: number; durationMs: number } | null = null;
/** The mix (by URI) whose ending song the user has already skipped past: it plays out without being shown. */
let tailSkipped: string | null = null;
/**
 * A dropped connection being retried on the song `uid` (see "Connection loss" below). `probe` asks the server every
 * RETRY_PROBE_MS whether it is back; `answered` is what the last probe heard.
 */
let netRetry: {
  uid: number;
  attempt: number;
  since: number;
  timer: ReturnType<typeof setTimeout> | null;
  probe: ReturnType<typeof setInterval> | null;
  answered: boolean;
} | null = null;
let netRetrySub: { remove(): void } | null = null;

// Sleep timer state (see "Sleep timer" below); declared here because `createNative` reads the gain.
const sleepTimer = () => sleepStore.getState().timer;
/** Whether the previous tick saw the player active: resuming after the deadline lapses instead of firing. */
let sleepWasActive = false;
/** Output gain the fade last applied (1 outside the fade). */
let sleepGain = 1;
/** Volume normalisation of the current song (1 = none, never above 1). It multiplies the fade: see `outputGain`. */
let normGain = 1;
/** What the player's volume was last set to (a new native player starts at 1). */
let appliedGain = 1;
let sleepTimeout: ReturnType<typeof setTimeout> | null = null;

// --- Audio session ---------------------------------------------------------------------------

let audioModePromise: Promise<void> | null = null;
let audioModeSet = false;

export function configureAudio(): Promise<void> {
  audioModePromise ??= setAudioModeAsync({
    playsInSilentMode: true,
    shouldPlayInBackground: true,
    interruptionMode: 'doNotMixPersistent',
    allowsRecording: false,
    shouldRouteThroughEarpiece: false,
  })
    .catch((e) => console.warn('[player] setAudioModeAsync failed', errorMessage(e)))
    .finally(() => {
      audioModeSet = true;
    });
  return audioModePromise;
}

function startNative() {
  if (!nat) return;
  if (audioModeSet) nat.play();
  else
    void configureAudio().then(() => {
      if (wantPlay) nat?.play();
    });
}

// --- Helpers ---------------------------------------------------------------------------------

const S = () => playerStore.getState();

type Source = { uri: string; name: string; headers?: Record<string, string> };

function sourceOf(t: AppTrack): Source | null {
  const r = resolveTrack(t);
  if (r.network && !r.localUri) {
    const uri = networkStreamUrl(r);
    return uri ? { uri, name: r.title } : null;
  }
  if (!r.streamUri) return null;
  return { uri: currentRequestUrl(r.streamUri), name: r.title, headers: authHeadersFor(r.streamUri) };
}

/** Identity of a loaded native source: its URI plus the credential it was loaded with. */
const srcKey = (s: Source) => `${s.uri}\n${s.headers?.Authorization ?? ''}`;

function metadataOf(t: AppTrack): AudioMetadata {
  const r = resolveTrack(t);
  const meta: AudioMetadata = { title: r.title, artist: r.artist, albumTitle: r.album };
  // The OS fetches lock-screen artwork without our headers; covers that need the token come from a local copy.
  meta.artworkUrl = lockArtwork(r.artworkUri, (local) => {
    if (lockActive && entries[index]?.track.key === t.key) nat?.updateLockScreenMetadata({ ...meta, artworkUrl: local });
  });
  const next = nextIndex();
  if (next !== null && next !== index) prefetchLockArtwork(resolveTrack(entries[next].track).artworkUri);
  return meta;
}

/**
 * Index the in-app Previous goes to from `i` (when not restarting the song); repeat-all wraps. Offline
 * (`offlineOnly`) it steps over streamed songs, like Next and the native window do.
 */
function prevIndexOf(i: number): number | null {
  return prevIndexIn(i, entries.length, S().repeat === 'all', offlinePlayable());
}

/** Offline (`offlineOnly`) only songs that play without the network count as a place to move to. */
function offlinePlayable(): ((j: number) => boolean) | undefined {
  const downloads = libIndex.getState().downloads;
  return (j: number) => {
    const track = entries[j].track;
    if (track.network) return playsOffline(track, downloads) || !networkUnavailable(track.network.source);
    return !offlineOnly || playsOffline(track, downloads);
  };
}

/**
 * Index that follows `index` during playback (Next, a song ending, an error skip); repeat-all wraps. Offline it
 * steps over streamed songs like Previous and the native window, so every forward path agrees (`nextIndexIn`).
 */
function nextIndex(): number | null {
  return nextIndexIn(index, entries.length, S().repeat === 'all', offlinePlayable());
}

/** Where Next on the last song wraps to: the first song, or offline the first downloaded one. */
function firstIndex(): number | null {
  return nextIndexIn(-1, entries.length, false, offlinePlayable());
}

/** What the screen shows as the current song: the one a crossfade is still fading out, else the one at `index`. */
function shown(): Pick<PlayerState, 'index' | 'current' | 'mixingInto'> {
  const current = entries[index]?.track ?? null;
  const at = tail ? entries.findIndex((e) => e.uid === tail!.uid) : -1;
  if (at >= 0) return { index: at, current: entries[at].track, mixingInto: current };
  tail = null;
  return { index, current, mixingInto: null };
}

function publishProgress() {
  const { positionMs, durationMs } = tail ?? own;
  const p = progressStore.getState();
  if (Math.abs(p.positionMs - positionMs) >= 1 || Math.abs(p.durationMs - durationMs) >= 1)
    progressStore.setState({ positionMs, durationMs });
}

/** Follows native's report of a running crossfade (see `tail`); no report means the ending song is over. */
function followMix(mix: MixTail | undefined, slot: number) {
  if (!mix) {
    tailSkipped = null;
    endTail();
    return;
  }
  if (mix.uri === tailSkipped) return;
  let uid = tail?.uri === mix.uri ? tail.uid : undefined;
  if (uid === undefined && natUris[slot - 1]?.split('\n')[0] === mix.uri) uid = natUids[slot - 1];
  if (uid === undefined || !entries.some((e) => e.uid === uid)) return endTail();
  const started = tail?.uid !== uid;
  tail = { uid, uri: mix.uri, positionMs: mix.position * 1000, durationMs: mix.duration * 1000 };
  // When it starts, native's move to the next song is about to be published (`onNativeIndex`), with this in place.
  if (!started) publishProgress();
}

/** The screen moves on to the song at `index`. */
function endTail() {
  if (!tail) return;
  tail = null;
  playerStore.setState(shown());
  publishProgress();
}

/** The user moved on from the ending song by hand, or the controls outside the app (which left it already) act. */
function skipTail() {
  if (!tail) return;
  tailSkipped = tail.uri;
  endTail();
}

function publishQueue(extra?: Partial<PlayerState>) {
  autoFrom = promoteAuto(index, autoFrom, entries.length);
  refreshNorm();
  playerStore.setState({
    queue: entries.map((e) => e.track),
    autoFrom,
    ...shown(),
    ...extra,
  });
  persistState();
  scheduleQueuePersist();
  scheduleAutoplay();
}

function publishIndex(extra?: Partial<PlayerState>) {
  if (radio && S().index !== index) autoEmptyUntil = 0;
  refreshNorm();
  const was = autoFrom;
  autoFrom = promoteAuto(index, autoFrom, entries.length);
  playerStore.setState({ ...shown(), ...(was !== autoFrom ? { autoFrom } : null), ...extra });
  persistState();
  if (was !== autoFrom) scheduleQueuePersist();
  scheduleAutoplay();
}

// --- Autoplay --------------------------------------------------------------------------------
// When what the user started runs out (one song from Search, the end of an album), related songs follow (autoplay.ts):
// other songs by the same artist, then the same album, then the rest of the library. Fetched from the server when it
// answers, else from this device's library (imported files and downloads), so autoplay works offline too.

/** The song autoplay is related to: the last one the user chose, kept while autoplay runs (reset by `playTracks`). */
let radio = false;
let autoSeed: AppTrack | null = null;
let autoFill: Promise<void> | null = null;
/** Bumped by `playTracks` and `stopAll`: a fill that started for another queue is dropped. */
let queueGen = 0;
/** After a fill found nothing new (the whole library is queued, nothing reachable), wait this long before asking again. */
const AUTOPLAY_EMPTY_WAIT_MS = 60_000;
let autoEmptyUntil = 0;
const AUTOPLAY_FETCH_MS = 6_000;
const AUTOPLAY_LIBRARY_PAGE = 400;

function autoplayCount(): number {
  return autoplayWanted({
    enabled: radio || settingsStore.getState().autoplay,
    repeatOff: S().repeat === 'off',
    index,
    length: entries.length,
    autoFrom,
  });
}

function scheduleAutoplay() {
  if (roomDispatch) return;
  if (!restored || autoFill || Date.now() < autoEmptyUntil || autoplayCount() === 0) return;
  autoFill = fillAutoplay()
    .catch((e) => {
      autoEmptyUntil = Date.now() + AUTOPLAY_EMPTY_WAIT_MS;
      console.warn('[player] autoplay failed', errorMessage(e));
    })
    .finally(() => {
      autoFill = null;
      scheduleAutoplay();
    });
}

/** Candidates for autoplay: the server's songs by the seed's artist and on its album, a library page, and this device's. */
async function autoplayPool(seed: AppTrack): Promise<{ artist: AppTrack[]; album: AppTrack[]; library: AppTrack[] }> {
  const local = await fetchLocalLibrary().catch(() => [] as AppTrack[]);
  const base = getServerBase();
  // Offline (or while a dropped connection is retried) the server isn't asked: this device's songs are what plays.
  if (!base || offlineOnly || netRetry) return { artist: [], album: [], library: local };
  const get = <T,>(path: string) => apiGet<T>(base, path, undefined, AUTOPLAY_FETCH_MS);
  const remote = seed.origin === 'remote';
  const libraryPage = async (): Promise<ApiTrack[]> => {
    const all = queryClient.getQueryData<ApiTrack[]>(['tracks', base, 'all']);
    if (all?.length) return all;
    const first = await get<ApiPage<ApiTrack>>(`/api/tracks${queryString({ sort: 'added', limit: AUTOPLAY_LIBRARY_PAGE })}`);
    if (first.total <= first.items.length) return first.items;
    // A big library: add a page from somewhere random, so "the rest of the library" isn't only the newest songs.
    const offset = Math.floor(Math.random() * (first.total - AUTOPLAY_LIBRARY_PAGE));
    const more = await get<ApiPage<ApiTrack>>(`/api/tracks${queryString({ sort: 'added', limit: AUTOPLAY_LIBRARY_PAGE, offset })}`).catch(() => null);
    return more ? [...first.items, ...more.items] : first.items;
  };
  const [artist, album, library] = await Promise.allSettled([
    remote && seed.artistId
      ? get<ApiArtist & { tracks: ApiTrack[] }>(`/api/artists/${encodeURIComponent(seed.artistId)}`).then((a) => a.tracks)
      : [],
    remote && seed.albumId
      ? get<ApiAlbum & { tracks: ApiTrack[] }>(`/api/albums/${encodeURIComponent(seed.albumId)}`).then((a) => a.tracks)
      : [],
    libraryPage(),
  ]);
  // Unreachable or refused: that part is just empty (the device's own songs still count).
  const tracks = (r: PromiseSettledResult<ApiTrack[]>) =>
    r.status === 'fulfilled' && Array.isArray(r.value) ? r.value.map((t) => fromApiTrack(t, base)) : [];
  return { artist: tracks(artist), album: tracks(album), library: [...tracks(library), ...local] };
}

async function fillAutoplay(): Promise<void> {
  const gen = queueGen;
  const seed = autoSeed ?? entries[Math.max(autoFrom - 1, index)]?.track;
  if (!seed) return;
  autoSeed = seed;
  const mode = settingsStore.getState().autoplayMode;
  const [pool, plays, liked] = await Promise.all([
    autoplayPool(seed),
    mode === 'Balanced' ? undefined : localPlayCounts().catch(() => undefined),
    mode === 'Familiar'
      ? localLikedKeys().catch(() => undefined)
      : undefined,
  ]);
  const want = autoplayCount();
  if (gen !== queueGen || want === 0) return;
  const plan = (exclude: ReadonlySet<string>, reference = seed) => planAutoplay({
    seed: reference,
    ...pool,
    mode,
    plays,
    liked,
    exclude,
    limit: want,
    shuffle: shuffled,
    keyOf: artistKey,
  });
  const playable = (tracks: AppTrack[]) => offlineOnly ? tracks.filter((t) => playsOffline(t)) : tracks;
  let picks = playable(plan(new Set(entries.map((entry) => entry.track.key))));
  // Radio can cycle after exhausting the library. Keep the current song and every upcoming song out of the refill.
  if (!picks.length && radio) {
    const recent = new Set(entries.slice(Math.max(0, index - 24)).map((entry) => entry.track.key));
    picks = playable(plan(recent));
    if (!picks.length) {
      const upcoming = new Set(entries.slice(index).map((entry) => entry.track.key));
      picks = playable(plan(upcoming, entries[index]?.track ?? seed));
    }
  }
  if (!picks.length) {
    autoEmptyUntil = Date.now() + AUTOPLAY_EMPTY_WAIT_MS;
    return;
  }
  const add = picks.map((t) => toEntry(resolveTrack(t)));
  entries = [...entries, ...add];
  original = [...original, ...add];
  publishQueue();
  syncWindow();
}

/** Drop the autoplay songs still to come (autoplay turned off, repeat turned on). */
function dropAutoplay() {
  if (autoFrom >= entries.length) return;
  const tail = new Set(entries.slice(autoFrom));
  entries = entries.slice(0, autoFrom);
  original = original.filter((e) => !tail.has(e));
  publishQueue();
  syncWindow();
}

settingsStore.subscribe((s, prev) => {
  if (s.autoplayMode !== prev.autoplayMode) {
    queueGen++;
    autoEmptyUntil = 0;
    dropAutoplay();
    scheduleAutoplay();
  }
  if (s.autoplay === prev.autoplay || radio) return;
  if (s.autoplay) scheduleAutoplay();
  else dropAutoplay();
});

// A streaming-quality change, or Wi-Fi ↔ mobile data, re-plans the songs still to come (their URLs carry the quality).
// `planWindow` never touches the current slot, so the song that is playing is never restarted or re-requested: it
// finishes at the quality it began with, and the change starts with the next one.
const qualityKey = (s: ReturnType<typeof settingsStore.getState>) =>
  `${s.streamQualityWifi}|${s.streamQualityMobile}|${s.streamQualityWeb}|${s.serverKind}`;
settingsStore.subscribe((s, prev) => {
  if (qualityKey(s) !== qualityKey(prev)) syncWindow();
});
watchNetKind();
onNetKindChange(syncWindow);
onServerRouteChange(() => {
  const main = getServerBase();
  if (offlineOnly && serverRequestUrl(main) !== main) setOfflineOnly(false);
  else syncWindow();
});
// The home address is gone and the current song was loaded from it: go on from the main one.
onServerRouteSettled(() => {
  const cur = entries[index];
  if (!cur || netRetry || !natReady || !staleRoute(natUris[natCur])) return;
  if (!playsOffline(cur.track)) load(index, wantPlay, livePositionMs());
});

/** A window slot still pointing at an address that is no longer in use. */
function staleRoute(key: string | undefined): boolean {
  const uri = key?.split('\n')[0];
  return !!uri && currentRequestUrl(uri) !== uri && serverRequestUrl(getServerBase()) === getServerBase();
}

function setProgress(positionMs: number, durationMs: number) {
  own = { positionMs, durationMs };
  publishProgress();
}

/** Per-track state. Also drops a seek aimed at the previous track; resumes playback it was holding back. */
function resetTrackCounters() {
  listenedMs = 0;
  lastTimeS = 0;
  recorded = false;
  heardMs = 0;
  counted = false;
  announced = false;
  curLoaded = false;
  started = false;
  seekGuard = null;
  streamOffsetMs = 0;
  if (pendingSeekMs !== null) {
    pendingSeekMs = null;
    if (wantPlay && natReady) startNative();
  }
}

function clearWatchdog() {
  if (watchdog) clearTimeout(watchdog);
  watchdog = null;
}

function isNativePlaying(): boolean {
  if (casting) return casting.clock.state === "PLAYING";
  try {
    return nat?.playing === true;
  } catch {
    return false; // released natively
  }
}

/**
 * Position in the current song: native's own clock when it is on this song and nothing is pending (status events
 * may lag far behind while JS is throttled), else the last published one.
 */
function livePositionMs(): number {
  if (casting) return seekGuard?.ms ?? castPosition(casting.clock, Date.now());
  const published = own.positionMs;
  if (!nat || !natReady || natBroken || advancingTo || pendingSeekMs !== null || seekGuard || !curLoaded) return published;
  try {
    if (nat.currentIndex !== natCur) return published;
    const t = nat.currentTime;
    return Number.isFinite(t) && t >= 0 ? t * 1000 + streamOffsetMs : published;
  } catch {
    return published;
  }
}

/**
 * Watches a load or play until native reports playing. A player can wedge without reporting an error: after a
 * Bluetooth headset vanished mid-song (battery died), every later load in that player hung until the timeout, and
 * the fresh player made for the retry started at once. So the first stall on a song is retried quietly, after
 * STALL_MS, in a new player at the same position; a second one is reported and handled like a dropped connection.
 * A streamed song first asks the server: when it doesn't answer, the connection hangs (Wi-Fi without internet, a
 * dead zone) and the player is fine, so it is one more network failure, retried in place (`stallAction`).
 * Once native has loaded the song the window counts from there (`onStatus`), and a loaded song still seeking to its
 * place gets another (`settling`): an outage retry that loads late is slow, not wedged.
 */
/** The Blednify server converts this song at the quality in force (a cold conversion can take a while to answer). */
function convertsOnBlednify(t: AppTrack): boolean {
  const s = settingsStore.getState();
  if ((s.serverKind ?? 'blednify') !== 'blednify') return false;
  const kbps = currentStreamKbps();
  return kbps !== null && predictServed(t, kbps, 'blednify') !== null;
}

function armWatchdog() {
  clearWatchdog();
  if (!wantPlay || started) return;
  const uid = entries[index]?.uid;
  if (uid === undefined) return;
  const quiet = quietRetryUid !== uid;
  const cur = entries[index]?.track;
  const networkFile = !!cur?.network && !playsOffline(cur);
  const converting = !!cur && !playsOffline(cur) && convertsOnBlednify(cur);
  watchdog = setTimeout(
    () => {
      watchdog = null;
      if (networkFile && !isNativePlaying()) onPlaybackError('Network storage took too long to respond');
      else void onStall(uid, quiet);
    },
    networkFile ? 45_000 : loadWindowMs({ quiet, converting, stallMs: STALL_MS, loadMs: LOAD_TIMEOUT_MS, convertMs: CONVERT_LOAD_MS }),
  );
}

async function onStall(uid: number, quiet: boolean, answers?: boolean): Promise<void> {
  // JS may be throttled (background) with native's "playing" events still queued; ask native directly
  // before tearing down a player that is in fact playing fine.
  catchUpNative();
  const cur = entries[index];
  const action = stallAction({
    // A watchdog armed meanwhile (a retry, a new load) owns the song now.
    current: wantPlay && !started && watchdog === null && cur?.uid === uid,
    nativePlaying: natReady && !natBroken && !advancingTo && isNativePlaying(),
    streams: !!cur && !playsOffline(cur.track),
    quiet,
    serverAnswers: answers,
    settling: seekInFlight && curLoaded,
  });
  switch (action) {
    case 'none':
      return;
    case 'rearm':
      armWatchdog();
      return;
    case 'started':
      started = true;
      errorsSincePlaying = 0;
      return;
    case 'probe':
      return onStall(uid, quiet, await serverAnswers());
    case 'network-error':
      onPlaybackError("Can't reach the server", true);
      return;
    case 'reload-new-player': {
      quietRetryUid = uid;
      const at = livePositionMs();
      natBroken = true;
      load(index, true, at);
      return;
    }
    case 'report-recreate':
      // The server answers but this player doesn't play: handle it like a dropped connection, in a new player.
      onPlaybackError(curLoaded ? 'Playback stalled' : 'Song took too long to load', true, true);
  }
}

// --- Native lifecycle ------------------------------------------------------------------------

function destroyNative() {
  if (!nat) return;
  const old = nat;
  natSub?.remove();
  natSub = null;
  natSkipSub?.remove();
  natSkipSub = null;
  natSeekSub?.remove();
  natSeekSub = null;
  natTransportSub?.remove();
  natTransportSub = null;
  nat = null;
  natReady = false;
  lockActive = false;
  try {
    old.destroy();
    old.release();
  } catch {
    // Already released natively.
  }
}

function createNative(): AudioPlaylist {
  destroyNative();
  const p = createAudioPlaylist({ updateInterval: UPDATE_INTERVAL_MS, loop: 'none' });
  natSub = p.addListener('playlistStatusUpdate', onStatus);
  natSkipSub = addRemoteSkipListener(p, (direction) => {
    skipTail();
    if (direction === 'next') player.next();
    else player.previous();
  });
  natSeekSub = addRemoteSeekListener(p, (ms) => player.seekFromOutside(ms, true));
  natTransportSub = addRemoteTransportListener(p, (playing) => playing ? player.play() : player.pause());
  setRoomControls(p, !!roomDispatch);
  nat = p;
  natUids = [];
  natUris = [];
  natCur = -1;
  natBroken = false;
  awaitingClear = false;
  sentItemGains = ''; // a new native player knows no gains yet
  sentSeekRelay = '';
  // ... and has no effects and no mix planned, which is what the default settings ask for.
  sentSound = soundKey(DEFAULT_SOUND);
  sentCrossfade = '[]';
  pushSound();
  applyLoop();
  // A player recreated mid-fade (a stall retry) starts at full volume; carry the fade and the song's gain over.
  appliedGain = 1;
  if (outputGain() !== 1 && Platform.OS !== 'web') {
    p.volume = outputGain();
    appliedGain = outputGain();
  }
  return p;
}

/**
 * Repeat-one is native (`loop = 'single'`) unless the loaded stream starts part-way (`streamOffsetMs`, a converted
 * Navidrome stream reloaded at a seek): native would replay only the tail from the seek point. Then the song ends
 * natively (no slots follow, see `desiredTail`) and `onNativeFinished` loads it again from its start.
 */
function loopsNatively(): boolean {
  return S().repeat === 'one' && streamOffsetMs === 0;
}

function applyLoop() {
  // Repeat-one would loop the song forever with "end of song" armed (see `chainsNext`).
  if (nat) nat.loop = loopsNatively() && chainsNext(sleepTimer()) ? 'single' : 'none';
}

const NOTIF_ASKED_KEY = 'player.notificationPermissionAsked';

/** Android 13+: the media notification (and its controls) needs POST_NOTIFICATIONS. Ask once. */
function ensureNotificationPermission() {
  if (Platform.OS !== 'android' || kv.getBoolean(NOTIF_ASKED_KEY)) return;
  kv.set(NOTIF_ASKED_KEY, true);
  requestNotificationPermissionsAsync().catch((e) => console.warn('[player] notification permission', errorMessage(e)));
}

function activateLockScreen(t: AppTrack, force = false) {
  if (!nat) return;
  ensureNotificationPermission();
  if (lockActive && !force) {
    nat.updateLockScreenMetadata(metadataOf(t));
    return;
  }
  nat.setActiveForLockScreen(true, metadataOf(t), {
    showNextTrack: true,
    showPreviousTrack: true,
    showSeekForward: false,
    showSeekBackward: false,
  });
  lockActive = true;
}

/**
 * Apply native playlist edits in one call (see header). The lock-screen session stays attached; its metadata is
 * refreshed to the current entry. Update the JS mirror (`natUids`/`natUris`/`natCur`) BEFORE calling this: on web,
 * status events fire synchronously mid-edit, and the track-count check in `onStatus` must already see the final
 * count to drop them.
 */
function editNative(edits: PlaylistEdit[]) {
  if (!nat || !edits.length) return;
  const cur = entries[index];
  pushItemGains(true); // before the edit: the new slots' gains must be known when native moves onto one
  pushSeekRelay();
  pushCrossfade();
  editPlaylist(nat, edits, lockActive && cur ? metadataOf(cur.track) : null);
}

/**
 * Bring JS up to date with the slot native is on right now. Native moves on its own (auto-advance, lock-screen /
 * media-key skips) and its status events reach JS later, so a decision based on `natCur` alone can be one press
 * behind. Also drops `advancingTo` when native has moved past the slot a JS skip was waiting for.
 */
function catchUpNative() {
  if (!nat || !natReady || natBroken) return;
  if (nat.trackCount !== natUids.length) return;
  const live = nat.currentIndex;
  if (live < 0 || live >= natUids.length || live === (advancingTo?.ci ?? natCur)) return;
  advancingTo = null;
  onNativeIndex(live);
}

type Slot = WindowSlot<Source>;

/**
 * Upcoming playable entries that may follow the current one natively, up to WINDOW_AHEAD. With repeat-all the
 * window wraps to the start of the queue (each entry once), so looping the queue is gapless like any advance.
 * While the phone is offline (`offlineOnly`) streamed entries are left out, so native doesn't fail into each one.
 */
function desiredTail(): Slot[] {
  if (roomDispatch) return [];
  // "End of song" armed: native ends at the current song and stops by itself (see `chainsNext`).
  if (!chainsNext(sleepTimer())) return [];
  // Repeat-one over a stream that starts part-way: nothing may follow, or native would advance instead of ending.
  if (S().repeat === 'one' && !loopsNatively()) return [];
  return planTail(entries.length, index, S().repeat === 'all', WINDOW_AHEAD, (i) => {
    const t = entries[i].track;
    if (offlineOnly && !t.network && !playsOffline(t)) return 'skip';
    if (t.network && !playsOffline(t) && networkUnavailable(t.network.source)) return 'skip';
    const src = sourceOf(t);
    return src ? { uid: entries[i].uid, src, key: srcKey(src) } : null;
  });
}

/**
 * Bring the native slots around the current one in line with the queue (see `planWindow`). In the background only
 * edits that keep playback going are made; the rest wait for the foreground (`windowDirty`).
 */
function syncWindow() {
  if (casting) { syncCastQueue(); return; }
  if (!nat || !natReady) return;
  // Native may have advanced before its event reached JS; catch up first.
  catchUpNative();
  if (!nat || !natReady) return;
  // After a JS-initiated skip native is already on `advancingTo.ci`, even though its event hasn't arrived yet.
  const curSlot = advancingTo?.ci ?? natCur;
  if (curSlot < 0 || curSlot >= natUids.length) return;
  const pi = prevIndexOf(index);
  const prevEntry = pi === null ? undefined : entries[pi];
  const prevSrc = prevEntry ? sourceOf(prevEntry.track) : null;
  const plan = planWindow({
    uids: natUids,
    keys: natUris,
    curSlot,
    want: desiredTail(),
    prev: prevEntry && prevSrc ? { uid: prevEntry.uid, src: prevSrc, key: srcKey(prevSrc) } : null,
    advancing: !!advancingTo,
    // Songs ahead that point at an address no longer in use are replaced even in the background.
    background: lockActive && AppState.currentState !== 'active' && !natUris.some((k, i) => i !== curSlot && staleRoute(k)),
  });
  if (plan.kind === 'none') {
    windowDirty = false;
    return;
  }
  if (plan.kind === 'defer') {
    windowDirty = true;
    return;
  }
  windowDirty = false;
  // The JS mirror first, then native in one call (see `editNative`).
  natUids = plan.uids;
  natUris = plan.keys;
  natCur -= plan.trimmed;
  editNative(plan.edits);
}

/**
 * (Re)load the native window around `idx`. The only path that touches the playing item, so it is used
 * for explicit jumps, never for ordinary auto-advance.
 */
function load(idx: number, play: boolean, positionMs = 0, keepCastResume = false, move?: CastMove) {
  if (!casting && !keepCastResume && nativeCast && kv.getString(CAST_RESUME)) forgetCastResume();
  const cur = entries[idx];
  if (!cur) return stopAll();
  clearWatchdog();
  // Another song: the retry (and the busy button it holds) was for the one we left.
  if (netRetry && netRetry.uid !== cur.uid) cancelNetworkRetry();
  const from = entries[index];
  index = idx;
  tail = null;
  pendingSeekMs = null;
  advancingTo = null;
  resetTrackCounters();
  wantPlay = play;
  lastCommandAt = Date.now();

  if (casting) {
    loadCast(cur, positionMs, play, move, from);
    return;
  }

  let src = sourceOf(cur.track);
  // A converted Navidrome / Codetta stream can't be sought: start it at the place instead (see `streamOffsetMs`).
  const startAt = src ? streamStartMs(positionMs, src.uri, cur.track, settingsStore.getState().serverKind ?? 'blednify', subsonicSeeksByOffset()) : 0;
  if (src && startAt > 0) {
    src = { ...src, uri: withTimeOffset(src.uri, startAt / 1000) };
    streamOffsetMs = startAt;
    positionMs = startAt;
  }
  setProgress(positionMs, cur.track.durationMs);

  savePersonalPosition(Math.round(positionMs));

  if (!src) {
    nat?.pause();
    publishIndex({ isPlaying: false, isBuffering: false });
    onPlaybackError(cur.track.network ? 'Network storage is unavailable' : cur.track.origin === 'remote' ? 'No server configured' : 'File is missing');
    return;
  }

  const n = !nat || natBroken ? createNative() : nat;
  // One native call (see `editNative`); the JS mirror is set first.
  const edits: PlaylistEdit[] = [{ op: 'clear' }];
  natUids = [];
  natUris = [];
  // The slot behind is what Previous plays (`prevIndexOf`, the same rule `syncWindow` keeps it to): offline the
  // previous downloaded song, with repeat-all on the first song the last one (a short queue then holds that song both
  // behind and ahead, as `syncWindow` would leave it).
  const pi = roomDispatch ? null : prevIndexOf(idx);
  const prev = pi !== null && pi !== idx ? entries[pi] : undefined;
  const prevSrc = prev ? sourceOf(prev.track) : null;
  if (prev && prevSrc) {
    edits.push({ op: 'add', source: prevSrc });
    natUids.push(prev.uid);
    natUris.push(srcKey(prevSrc));
  }
  edits.push({ op: 'add', source: src });
  natUids.push(cur.uid);
  natUris.push(srcKey(src));
  natCur = natUids.length - 1;
  for (const w of desiredTail()) {
    edits.push({ op: 'add', source: w.src });
    natUids.push(w.uid);
    natUris.push(w.key);
  }
  edits.push({ op: 'skipTo', index: natCur });
  applyLoop(); // the stream may start part-way now (or no longer), which decides if repeat-one is native
  // The rebuilt window starts on the previous song's slot; ignore native until it lands on ours.
  advancingTo = { ci: natCur, until: Date.now() + 2_000 };
  natReady = true;
  windowDirty = false;
  awaitingClear = true;
  editNative(edits);

  // A stream started at the place has nothing left to seek to.
  pendingSeekMs = positionMs > 0 && streamOffsetMs === 0 ? positionMs : null;
  if (pendingSeekMs !== null) guardSeek(pendingSeekMs);
  seekNativeEarly();
  if (pendingSeekMs !== null && Platform.OS === 'web') {
    // The web backend applies a seek once metadata arrives, so play() can run now, inside the user's tap.
    void n.seekTo(pendingSeekMs / 1000);
    pendingSeekMs = null;
  }
  publishIndex({ isPlaying: play, isBuffering: play });
  if (play) {
    // Attached already: `editNative` refreshed its metadata.
    if (!lockActive) activateLockScreen(cur.track);
    if (pendingSeekMs === null) startNative();
    armWatchdog();
  }
}

/**
 * Hand the place a rebuilt window is heading for (`pendingSeekMs`) to native before it loads. ExoPlayer keeps a seek
 * made while idle or preparing, so the lock screen and notification show the right position while it loads (they
 * showed 0:00 through an outage while the app showed 2:18). The seek on load stays as the backup (see `onStatus`).
 */
function seekNativeEarly() {
  if (pendingSeekMs === null || !nat || Platform.OS === 'web') return;
  void nat.seekTo(Math.max(0, pendingSeekMs - streamOffsetMs) / 1000).catch(() => undefined);
}

function stopAll() {
  publishUsbReport();
  if (casting) void finishCast('empty');
  else if (nativeCast && kv.getString(CAST_RESUME)) forgetCastResume();
  clearWatchdog();
  cancelNetworkRetry();
  advancingTo = null;
  wantPlay = false;
  pendingSeekMs = null;
  if (nat) {
    awaitingClear = true;
    nat.clear();
    if (lockActive) nat.clearLockScreenControls();
  }
  lockActive = false;
  natUids = [];
  natUris = [];
  natCur = -1;
  natReady = false;
  tail = null;
  entries = [];
  original = [];
  index = -1;
  autoFrom = 0;
  radio = false;
  autoSeed = null;
  queueGen++;
  resetTrackCounters();
  setProgress(0, 0);
  publishQueue({ isPlaying: false, isBuffering: false });
}

// --- Native events ---------------------------------------------------------------------------

function onNativeIndex(ci: number) {
  const uid = natUids[ci];
  const forward = ci > natCur;
  const oneBack = ci === natCur - 1;
  natCur = ci;
  const idx = entries.findIndex((e) => e.uid === uid);
  if (idx < 0) {
    // The entry native moved to was removed from the queue in the meantime (its slot not yet synced): go where
    // that move meant to go, not back to the song being left (which replayed it from the start).
    const ni = forward ? nextIndex() : (prevIndexOf(index) ?? Math.max(index, 0));
    if (ni === null) {
      wantPlay = false;
      savePersonalPosition(0);
      load(0, false);
      return;
    }
    load(Math.min(Math.max(ni, 0), entries.length - 1), wantPlay);
    return;
  }
  // Native moved to a slot that doesn't follow the queue (a stale previous slot, or a repeat-all wrap left after
  // repeat was turned off; see `resolveNativeMove`): do what the in-app buttons do instead.
  const move = resolveNativeMove({
    forward,
    oneBack,
    idx,
    index,
    prevIdx: prevIndexOf(index),
    nextIdx: nextIndex(),
    repeatAll: S().repeat === 'all',
  });
  if (move.kind !== 'accept') {
    savePersonalPosition(0);
    if (move.kind === 'stop') {
      wantPlay = false;
      load(0, false);
    } else load(move.index, wantPlay);
    return;
  }
  // `next()` already moved JS to this entry and reset its counters; a seek made since then targets this song.
  const expected = idx === index;
  index = idx;
  const t = entries[idx].track;
  if (!expected) {
    resetTrackCounters();
    setProgress(0, t.durationMs);
    savePersonalPosition(0);
  }
  publishIndex();
  if (lockActive) nat?.updateLockScreenMetadata(metadataOf(t));
  // Top up the window (a no-op until it runs low or is out of date).
  syncWindow();
  armWatchdog();
}

/** Every status event is also the sleep timer's clock (see "Sleep timer"). */
function onStatus(s: NativeStatus) {
  handleStatus(s);
  tickSleep();
}

function handleStatus(s: NativeStatus) {
  if (awaitingClear) {
    if (s.trackCount === 0) awaitingClear = false;
    return;
  }
  // Events emitted before the latest add/remove describe a different window; skip them.
  if (s.trackCount !== natUids.length || !natReady) return;
  if (hasUsbSound) publishUsbReport(usbOnLocalOutput(true, soundStore.getState().bitPerfectUsb, !!roomDispatch, !!casting || castOutputChanging) ? s.usb : undefined);
  if (advancingTo) {
    if (s.currentIndex !== advancingTo.ci && Date.now() < advancingTo.until) return;
    advancingTo = null;
  }
  followMix(s.mix, s.currentIndex);

  if (s.currentIndex !== natCur && s.currentIndex >= 0 && s.currentIndex < natUids.length) {
    // Act on where native is now, not on this event: it may predate later skips (a burst of media-key presses),
    // and taking its slot would move JS back a song.
    catchUpNative();
    if (awaitingClear || !natReady) return; // a reload happened; this event is stale now
    if (s.currentIndex !== natCur) return; // stale: its position and state describe another slot
  }

  if (s.error) {
    const e = s.error;
    const network = s.network === true || isNetworkError(e);
    const track = entries[index]?.track;
    if (track?.network && !playsOffline(track)) onPlaybackError('Could not play this song from network storage');
    else if (network) onPlaybackError("Can't reach the server", true);
    else {
      console.warn('[player] playback error', errorMessage(e));
      const { message, stop } = describeError(e, entries[index]?.track);
      onPlaybackError(message, false, false, stop);
    }
    return;
  }
  if (s.didJustFinish) {
    onNativeFinished();
    return;
  }

  const cur = entries[index]?.track;
  if (s.isLoaded && !curLoaded) {
    curLoaded = true;
    // The watchdog was armed when the load (or an outage retry) began: count its window from the load now, so a load
    // that finished late isn't taken for a wedged player while it seeks and starts (it recreated a resumed song).
    if (!started) armWatchdog();
  }
  if (s.isLoaded && s.playing && !started) {
    started = true;
    errorsSincePlaying = 0;
    clearWatchdog();
  }
  if (s.isLoaded && pendingSeekMs !== null) {
    const ms = pendingSeekMs;
    pendingSeekMs = null;
    // Usually native is there already (the place was handed to it before the load, see `seekNativeEarly`).
    if (Math.abs(s.currentTime * 1000 + streamOffsetMs - ms) < SEEK_TOLERANCE_MS) {
      if (wantPlay) startNative();
      return;
    }
    seekInFlight = true;
    void nat
      ?.seekTo(Math.max(0, ms - streamOffsetMs) / 1000)
      .catch(() => undefined)
      .finally(() => {
        seekInFlight = false;
        if (wantPlay) startNative();
      });
    return;
  }

  // Native reports the window's end once (`didJustFinish`); later events only say "loaded, not playing, at the
  // end". If that one event was dropped (it arrived mid-edit or mid-skip), finish here instead of reading it as
  // a pause below, which left playback stopped for good.
  if (
    wantPlay &&
    started &&
    s.isLoaded &&
    !s.playing &&
    !s.isBuffering &&
    natCur === natUids.length - 1 &&
    s.duration > 0 &&
    s.currentTime >= s.duration - 0.3
  ) {
    onNativeFinished();
    return;
  }

  // External play/pause (lock screen, headset, audio focus) updates intent once settled.
  if (s.isLoaded && !s.isBuffering && pendingSeekMs === null && Date.now() - lastCommandAt > 1_000)
    wantPlay = s.playing;

  const positionMs = Math.max(0, s.currentTime * 1000) + streamOffsetMs;
  if (seekGuard && (Math.abs(positionMs - seekGuard.ms) < SEEK_TOLERANCE_MS || Date.now() > seekGuard.until))
    seekGuard = null;
  // A stream started part-way is as long as what is left of the song: the song's own length is the duration.
  if (statusSetsPosition({ isLoaded: s.isLoaded, seekGuarded: seekGuard !== null }))
    setProgress(positionMs, streamOffsetMs === 0 && s.duration > 0 ? s.duration * 1000 : (cur?.durationMs ?? 0));

  publishPlaybackStatus(s, positionMs, cur);
}

function publishPlaybackStatus(
  s: Pick<NativeStatus, 'playing' | 'isBuffering' | 'isLoaded' | 'currentTime' | 'duration'>,
  positionMs: number,
  cur: AppTrack | undefined,
) {
  const statusAt = Date.now();
  if (s.playing) {
    const d = s.currentTime - lastTimeS;
    if (!seekGuard && d > 0) listenedMs += Math.min(d, 5) * 1000;
    if (!recorded && listenedMs >= RECENT_AFTER_MS && cur) {
      recorded = true;
      void recordRecent(cur).catch((e) => console.warn('[player] recordRecent failed', errorMessage(e)));
    }
    // Stats: what was heard since the last event, never more than the wall clock allows (a seek, or a jump after
    // a load, moves currentTime without anything being heard; background events may come seconds apart).
    if (!seekGuard && d > 0 && cur && lastStatusAt) {
      // `d` is song time: at 2× two seconds of song are heard in one. Listening time is the clock's, whether the song
      // counts as played is how much of the song went by.
      const speed = casting ? 1 : soundStore.getState().speed;
      const heard = Math.min((d * 1000) / speed, statusAt - lastStatusAt + 500);
      heardMs += heard * speed;
      noteListening(cur, heard);
      if (!announced) {
        announced = true;
        reportNowPlaying(cur);
        lbNowPlaying(cur);
      }
      reportProgress(cur, positionMs);
      if (!counted && heardMs >= playThresholdMs(cur.durationMs || s.duration * 1000)) {
        counted = true;
        notePlay(cur);
        reportPlayed(cur);
        lbPlayed(cur);
      }
    }
    if (s.isLoaded) {
      errorStreak = 0;
      // A streamed song plays (the user picked one): the server answers, so offline playback is over.
      if (offlineOnly && cur && !playsOffline(cur)) setOfflineOnly(false);
      if (netRetry) {
        cancelNetworkRetry();
        playerStore.setState({ error: null });
        // The server is back: Home and Settings stop saying "Server offline" now, not at their next health poll.
        void queryClient.invalidateQueries({ queryKey: ['health'] });
      }
    }
  }
  lastTimeS = s.currentTime;
  lastStatusAt = statusAt;

  const { isPlaying, isBuffering } = publishedPlayState({
    nativePlaying: s.playing,
    nativeBuffering: s.isBuffering,
    isLoaded: s.isLoaded,
    wantPlay,
    retrying: netRetry !== null,
  });
  const st = S();
  // Use only trusted ticks. An external pause (headset, notification) never passes through pause().
  if (s.isLoaded && !seekGuard && !roomDispatch) {
    const moved = lastSavedPositionMs === undefined || Math.abs(positionMs - lastSavedPositionMs) >= POSITION_SAVE_MS;
    if (s.playing ? moved : st.isPlaying && !s.isBuffering) savePersonalPosition(Math.round(positionMs));
  }
  if (st.isPlaying !== isPlaying || st.isBuffering !== isBuffering || (st.error && isPlaying && s.isLoaded))
    playerStore.setState({ isPlaying, isBuffering, ...(isPlaying && s.isLoaded ? { error: null } : null) });
}

function onNativeFinished() {
  if (roomDispatch) {
    if (sleepTimer()?.kind === 'endOfSong') {
      clearSleep();
      roomDispatch({ type: 'localPause' });
    }
    wantPlay = false;
    playerStore.setState({ isPlaying: false, isBuffering: false });
    roomDispatch({ type: 'finish' });
    return;
  }
  // Native window ended. Either the queue really ended, or the next entry had no playable source.
  const ni = nextIndex();
  const end = songEndAction(sleepTimer(), ni);
  if (end.kind === 'stop') {
    // "End of song" fired: stop on the song that follows, so Play resumes there. The timer is cleared without
    // re-syncing the window, which `load` rebuilds (adding slots to an ended ExoPlayer could start them).
    clearSleep();
    applyLoop();
    wantPlay = false;
    if (end.at === null) endOfQueue();
    else {
      savePersonalPosition(0);
      load(end.at, false, 0, false, 'ended');
    }
    return;
  }
  // Repeat-one over a stream that started part-way (see `loopsNatively`): the song again from its start.
  if (S().repeat === 'one') {
    load(index, true);
    return;
  }
  // `ni === index` is repeat-all over a one-song queue: play it again.
  if (ni !== null) {
    load(ni, true, 0, false, 'ended');
    return;
  }
  // The song ended before autoplay songs arrived (a slow server): carry on once they do.
  scheduleAutoplay();
  const fill = autoFill;
  if (fill) {
    const uid = entries[index]?.uid;
    playerStore.setState({ isBuffering: true });
    void fill.then(() => {
      if (entries[index]?.uid !== uid || !wantPlay) return;
      const n = nextIndex();
      if (n !== null && n !== index) load(n, true, 0, false, 'ended');
      else endOfQueue();
    });
    return;
  }
  endOfQueue();
}

function endOfQueue() {
  wantPlay = false;
  savePersonalPosition(0);
  load(0, false, 0, false, 'ended');
}

/**
 * Words for a playback error that isn't a dropped connection. Android errors carry Media3's `code` and the HTTP
 * `httpStatus` (expo-audio patch); their own message ("Source error") means nothing to a listener. A refused token
 * fails every song the same way, so it stops instead of skipping.
 */
function describeError(e: unknown, t: AppTrack | undefined): { message: string; stop: boolean } {
  if (typeof e === 'string') return { message: e, stop: false };
  const { code, httpStatus } = (e && typeof e === 'object' ? e : {}) as { code?: unknown; httpStatus?: unknown };
  const title = t ? `“${t.title}”` : 'This song';
  if (httpStatus === 401 || httpStatus === 403)
    return { message: "Your server didn't accept the access token. Check it in Settings.", stop: true };
  if (httpStatus === 404) return { message: `${title} is no longer on the server`, stop: false };
  const c = Number(code);
  // 3xxx: the file couldn't be parsed; 4xxx: decoding failed.
  if (c >= 3000 && c < 5000) return { message: `Can't play ${title}: the file is damaged or unsupported`, stop: false };
  if (t && playsOffline(t) && c >= 2000 && c < 3000) return { message: `Can't open the file of ${title}`, stop: false };
  return { message: `Couldn't play ${title}`, stop: false };
}

/** Android errors carry `{ code, httpStatus }` (see the expo-audio patch). */
function isNetworkError(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false;
  const { code, httpStatus } = e as { code?: unknown; httpStatus?: unknown };
  return NETWORK_ERROR_CODES.has(Number(code)) || (typeof httpStatus === 'number' && isTransientHttpStatus(httpStatus));
}

// --- Connection loss -------------------------------------------------------------------------
// A dropped connection is not the song's fault: skipping would fail on every following song too and lose the
// place in this one. Stay on it and reload from the same position until the network is back. The place survives
// every step: only a loaded player's status moves the published position (`statusSetsPosition`), and a retry of a
// window that never loaded seeks back to it (`retrySeekMs`).

function cancelNetworkRetry() {
  if (netRetry?.timer) clearTimeout(netRetry.timer);
  if (netRetry?.probe) clearInterval(netRetry.probe);
  netRetry = null;
  netRetrySub?.remove();
  netRetrySub = null;
  if (S().retrying) playerStore.setState({ retrying: false });
}

function retryAfterNetworkError() {
  const r = netRetry;
  const cur = entries[index];
  if (!r || !cur || cur.uid !== r.uid || !wantPlay) return cancelNetworkRetry();
  if (r.timer) clearTimeout(r.timer);
  r.timer = null;
  r.attempt++;
  if (!retryInPlace()) load(index, true, own.positionMs);
}

/**
 * Android: retry the current song where it stopped without rebuilding the window. After a playback error ExoPlayer
 * keeps its playlist, slot and position and sits idle; the patched `editWindow` re-prepares an idle player, so an
 * empty edit batch does just that. The lock-screen session, its metadata and buttons, and the songs queued ahead
 * stay as they are, instead of being cleared and re-added on every attempt of an outage. False when the player
 * can't be reused (web, a player marked for recreation after a stall, or native is no longer on this song's slot);
 * the caller then reloads.
 */
function retryInPlace(play = true): boolean {
  const cur = entries[index];
  if (Platform.OS === 'web' || !nat || natBroken || awaitingClear || !cur || natUids[natCur] !== cur.uid) return false;
  try {
    if (nat.trackCount !== natUids.length || nat.currentIndex !== natCur) return false;
    // Loaded from an address that is no longer in use: the caller reloads from the current one.
    if (staleRoute(natUris[natCur])) return false;
  } catch {
    return false; // released natively
  }
  clearWatchdog();
  advancingTo = null;
  // A window rebuilt at a position that failed before loading would come back at 0: seek once it loads, like `load`.
  pendingSeekMs = retrySeekMs({ curLoaded, pendingSeekMs, publishedMs: own.positionMs });
  if (pendingSeekMs !== null) guardSeek(pendingSeekMs);
  started = false;
  natReady = true;
  lastCommandAt = Date.now();
  editPlaylist(nat, [], null);
  seekNativeEarly();
  if (play && pendingSeekMs === null) startNative();
  armWatchdog();
  return true;
}

let parkedProbe: ReturnType<typeof setInterval> | null = null;

function stopParkedProbe() {
  if (parkedProbe) clearInterval(parkedProbe);
  parkedProbe = null;
}

/**
 * A dropped connection while paused (`parksUntilServerAnswers`): ask the server every RETRY_PROBE_MS whether it is
 * back, and once it answers re-prepare the player in place without playing it (`retryInPlace(false)`). A Play pressed
 * on the lock screen meanwhile is in native's play-when-ready, so the song then plays and `onStatus` takes it as an
 * external Play; otherwise it waits paused, loaded where it was. Ends when anything else takes the player over
 * (Play in the app, another song, a retry) or after NETWORK_GIVE_UP_MS.
 */
function reviveWhenServerAnswers() {
  stopParkedProbe();
  const uid = entries[index]?.uid;
  const p = nat;
  if (uid === undefined || !p) return;
  const since = Date.now();
  const parked = () => !natReady && !wantPlay && !netRetry && nat === p && !natBroken && entries[index]?.uid === uid;
  let asking = false;
  const probe = setInterval(() => {
    if (asking) return;
    if (parkedProbe !== probe || !parked() || Date.now() - since > NETWORK_GIVE_UP_MS) {
      if (parkedProbe === probe) stopParkedProbe();
      return;
    }
    asking = true;
    void serverAnswers()
      .then((ok) => {
        if (!ok || parkedProbe !== probe || !parked()) return;
        stopParkedProbe();
        if (retryInPlace(false)) playerStore.setState({ error: null });
      })
      .finally(() => {
        asking = false;
      });
  }, RETRY_PROBE_MS);
  parkedProbe = probe;
}

/** The next entry after the current one that plays without the network (downloaded or on-device), if any. */
function nextOfflineIndex(): number | null {
  const downloads = libIndex.getState().downloads;
  const ni = nextIndexIn(index, entries.length, S().repeat === 'all', (j) => playsOffline(entries[j].track, downloads));
  return ni === index ? null : ni;
}

/**
 * The phone itself is offline (airplane mode, no data in the subway), or a home-network server can't be reached
 * from mobile data: waiting on a streamed song can take as long as that lasts, so move on to the next song that
 * plays offline. Retrying in place stays for a server or connection that may come back any moment (`reach.ts`).
 */
function skipToOfflineSongIfOffline(uid: number) {
  void getNetworkStateAsync()
    .then(async (net) => {
      await waitForServerRoute();
      const main = getServerBase();
      const local = isLocalHost(main) || serverRequestUrl(main) !== main;
      const verdict = offlineVerdict(net, local);
      if (verdict === 'online' || (verdict === 'probe' && (await serverAnswers()))) return;
      if (!netRetry || netRetry.uid !== uid || entries[index]?.uid !== uid || !wantPlay) return;
      const ni = nextOfflineIndex();
      if (ni === null) return;
      cancelNetworkRetry();
      playerStore.setState({ error: 'Offline · playing your downloads', errorId: S().errorId + 1 });
      setOfflineOnly(true);
      load(ni, true);
    })
    .catch(() => undefined);
}

/** The server answers a quick unauthenticated health check (GET /api/health, or the Subsonic ping / Jellyfin public info) within PROBE_TIMEOUT_MS. */
async function serverAnswers(): Promise<boolean> {
  const base = serverRequestUrl(getServerBase());
  if (!base) return false;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), PROBE_TIMEOUT_MS);
  try {
    const res = await fetch(`${base}${probePath(settingsStore.getState().serverKind)}`, { signal: ctrl.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

let offlineSub: { remove(): void } | null = null;
let lanProbe: ReturnType<typeof setInterval> | null = null;

/** Playing only downloads: leave once the server is back for sure (`backOnlineVerdict`). */
function checkBackOnline(net: NetState) {
  const verdict = backOnlineVerdict(net, isLocalHost(getServerBase()));
  if (verdict === 'online') setOfflineOnly(false);
  else if (verdict === 'probe')
    void serverAnswers().then((ok) => {
      if (ok && offlineOnly) setOfflineOnly(false);
    });
}

/** Enter or leave offline playback; back online, the window is filled with streamed songs again. */
function setOfflineOnly(on: boolean) {
  if (offlineOnly === on) return;
  offlineOnly = on;
  if (on) {
    offlineSub ??= addNetworkStateListener(checkBackOnline);
    // A LAN server can come back without the phone's network changing (a VPN reconnects, the server restarts).
    if (isLocalHost(getServerBase()))
      lanProbe ??= setInterval(() => void getNetworkStateAsync().then(checkBackOnline).catch(() => undefined), LAN_REPROBE_MS);
    return;
  }
  offlineSub?.remove();
  offlineSub = null;
  if (lanProbe) clearInterval(lanProbe);
  lanProbe = null;
  syncWindow();
}

function waitForNetwork(message: string) {
  const cur = entries[index];
  if (!cur) return;
  if (!netRetry || netRetry.uid !== cur.uid) {
    cancelNetworkRetry();
    netRetry = { uid: cur.uid, attempt: 0, since: Date.now(), timer: null, probe: null, answered: false };
    // Only the first failure is announced; retries stay quiet until one works or we give up.
    playerStore.setState({ error: `${message}. Retrying…`, errorId: S().errorId + 1, retrying: true });
    if (!playsOffline(cur.track)) skipToOfflineSongIfOffline(cur.uid);
  }
  const r = netRetry;
  if (Date.now() - r.since > NETWORK_GIVE_UP_MS) {
    cancelNetworkRetry();
    wantPlay = false;
    playerStore.setState({ isPlaying: false, isBuffering: false, error: message, errorId: S().errorId + 1 });
    return;
  }
  playerStore.setState({ isPlaying: false, isBuffering: true });
  const delay = NETWORK_RETRY_MS[Math.min(r.attempt, NETWORK_RETRY_MS.length - 1)];
  r.timer = setTimeout(retryAfterNetworkError, delay);
  // Resume as soon as the server answers again instead of at the next backoff tick (`probeRetriesNow`).
  if (!r.probe && !playsOffline(cur.track)) r.probe = setInterval(() => void probeDuringRetry(r), RETRY_PROBE_MS);
  netRetrySub ??= addNetworkStateListener((net) => {
    if (net.isConnected !== false && netRetry?.timer) retryAfterNetworkError();
  });
}

let probing = false;

async function probeDuringRetry(r: NonNullable<typeof netRetry>) {
  if (probing || netRetry !== r) return;
  probing = true;
  try {
    const answers = await serverAnswers();
    if (netRetry !== r) return;
    const waiting = r.timer !== null;
    const now = probeRetriesNow({ answers, answeredBefore: r.answered, waiting });
    // Heard during an attempt, an answer isn't acted on, so it mustn't use up the "server is back" edge either.
    if (waiting) r.answered = answers;
    if (now) retryAfterNetworkError();
  } finally {
    probing = false;
  }
}

function onPlaybackError(message: string, network = false, recreate = false, stop = false) {
  // Auto-skip only while the user wants playback; a paused/stopped player just reports the error.
  const resume = wantPlay;
  if (network) {
    const uri = natUris[natCur]?.split('\n')[0];
    if (uri) void serverConnectionFailed(uri);
  }
  clearWatchdog();
  // Android: the next `load()` rebuilds the window in the same player (the patched native side re-prepares it), so
  // the lock-screen session stays attached and keeps its next/previous buttons and seek bar. A new player is made
  // only when it fails again before playing, in case it is what is stuck. A dropped connection doesn't count
  // towards that: its retries re-prepare the same player in place (`retryInPlace`), however many it takes, and a
  // player that really hangs is caught by the watchdog (`recreate`). The web backend is always recreated.
  const web = Platform.OS === 'web';
  const { retrying, natBroken: broken } = errorPlan({ network, wantPlay: resume, recreate, web, errorsSincePlaying });
  // Paused, a dropped connection waits for the server and is re-prepared in the same player, like a retry.
  const parks = parksUntilServerAnswers({ network, wantPlay: resume, web });
  if (!recreate && !web && !retrying && !parks) errorsSincePlaying++;
  natBroken = broken && !parks;
  natReady = false;
  // A retry still has to reach the place a load was heading for (`retryInPlace`); anything else moves on.
  if (!retrying) pendingSeekMs = null;
  if (retrying) {
    waitForNetwork(message);
    return;
  }
  cancelNetworkRetry();
  errorStreak++;
  playerStore.setState({ error: message, errorId: S().errorId + 1, isBuffering: false });
  const ni = roomDispatch ? null : nextIndex();
  if (stop || !resume || errorStreak >= Math.min(MAX_ERROR_STREAK, entries.length) || ni === null) {
    wantPlay = false;
    playerStore.setState({ isPlaying: false });
    if (parks) reviveWhenServerAnswers();
    return;
  }
  load(ni, true);
}

// --- Persistence -----------------------------------------------------------------------------
// The queue is stored as compact rows (queue-rows.ts) and saved debounced, only when it really changed. The
// index, modes and the current track are a tiny key written right away. At launch only that key is read, so the
// mini player has its song on the first frame; the queue itself is parsed after first paint (`restoreQueue`, from
// startCore) or, at the latest, on the first player call.

/** `auto`: how many songs at the end are autoplay ones (absent before autoplay, read as none). */
type PersistedQueue = { rows: QueueRow[]; original: number[]; auto?: number };
type LegacyQueue = { queue: AppTrack[]; original: number[] };
type PersistedState = { index: number; repeat: RepeatMode; shuffle: boolean; cur?: QueueRow; radio?: true };

/** The saved queue has been read into `entries`; until then nothing may write it (it would save an empty queue). */
let restored = false;
let persistTimer: ReturnType<typeof setTimeout> | null = null;
let persistPendingSince = 0;
let lastQueueJson: string | null = null;

function persistState() {
  if (roomDispatch || !restored) return;
  const { repeat, shuffle } = S();
  const cur = entries[index]?.track;
  kv.set(STATE_KEY, JSON.stringify({ index, repeat, shuffle, radio: radio ? true : undefined, cur: cur ? toRow(cur) : undefined } satisfies PersistedState));
}

function scheduleQueuePersist() {
  if (roomDispatch || !restored) return;
  const now = Date.now();
  if (persistTimer) {
    // Keep pushing the save back while edits keep coming, but not forever.
    if (now - persistPendingSince > QUEUE_SAVE_MAX_WAIT_MS) return;
    clearTimeout(persistTimer);
  } else {
    persistPendingSince = now;
  }
  persistTimer = setTimeout(flushQueuePersist, QUEUE_SAVE_DEBOUNCE_MS);
}

function flushQueuePersist() {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = null;
  persistQueueNow();
}

function persistQueueNow() {
  if (!restored) return;
  const pos = new Map(entries.map((e, i) => [e.uid, i]));
  const data: PersistedQueue = {
    rows: entries.map((e) => toRow(e.track)),
    original: original.map((e) => pos.get(e.uid) ?? -1).filter((i) => i >= 0),
    ...(autoFrom < entries.length ? { auto: entries.length - autoFrom } : null),
  };
  const json = JSON.stringify(data);
  // Many publishes only change URIs (a download landed), which rows don't store.
  if (json === lastQueueJson) return;
  lastQueueJson = json;
  kv.set(QUEUE_KEY, json);
}

function savePersonalPosition(ms: number) {
  if (roomDispatch || ms === lastSavedPositionMs) return;
  kv.set(POSITION_KEY, ms);
  lastSavedPositionMs = ms;
}

function savePosition() {
  savePersonalPosition(Math.round(own.positionMs));
}

function readState(): Partial<PersistedState> {
  try {
    const raw = kv.getString(STATE_KEY);
    const st: unknown = raw ? JSON.parse(raw) : null;
    return st && typeof st === 'object' ? (st as Partial<PersistedState>) : {};
  } catch {
    return {};
  }
}

/** Modes and the current song only (see above). Restores everything now when the saved state predates `cur`. */
function restoreHead() {
  const st = readState();
  playerStore.setState({ repeat: st.repeat === 'all' || st.repeat === 'one' ? st.repeat : 'off', shuffle: !!st.shuffle });
  const t = st.cur ? fromRow(st.cur) : null;
  if (!t) return restoreQueue();
  playerStore.setState({ queue: [t], index: 0, current: t });
  setProgress(kv.getNumber(POSITION_KEY) ?? 0, t.durationMs);
}

/** Reads the saved queue (once). Migrates the old full-JSON format. Safe to call any number of times. */
export function restoreQueue() {
  if (restored) return;
  restored = true;
  const st = readState();
  radio = st.radio === true;
  let migrated = false;
  try {
    let tracks: (AppTrack | null)[] = [];
    let order: unknown = [];
    let autoCount: unknown = 0;
    const ctx = currentCtx();
    const raw = kv.getString(QUEUE_KEY);
    if (raw) {
      lastQueueJson = raw;
      const q = JSON.parse(raw) as Partial<PersistedQueue>;
      tracks = Array.isArray(q.rows) ? q.rows.map((r) => fromRow(r, ctx)) : [];
      order = q.original;
      autoCount = q.auto;
    } else {
      const legacy = kv.getString(LEGACY_QUEUE_KEY);
      if (legacy) {
        migrated = true;
        const q = JSON.parse(legacy) as Partial<LegacyQueue>;
        tracks = Array.isArray(q.queue)
          ? q.queue.map((t) => (t && typeof t === 'object' && typeof t.key === 'string' ? resolveTrack(fromStorable(t, ctx.base), ctx) : null))
          : [];
        order = q.original;
      }
    }
    // Saved positions → positions after dropping unreadable rows.
    const at: number[] = [];
    entries = [];
    for (const t of tracks) {
      at.push(t ? entries.length : -1);
      if (t) entries.push(toEntry(t));
    }
    const orig = Array.isArray(order) ? order.map((i) => (typeof i === 'number' ? (at[i] ?? -1) : -1)) : [];
    original =
      orig.length === entries.length && new Set(orig).size === entries.length && orig.every((i) => i >= 0)
        ? orig.map((i) => entries[i])
        : entries.slice();
    // Autoplay songs (the last `auto` rows) are kept only while they still end both orders the same way.
    const savedFrom = tracks.length - (typeof autoCount === 'number' && autoCount > 0 ? Math.min(autoCount, tracks.length) : 0);
    const from = at.slice(0, savedFrom).filter((i) => i >= 0).length;
    const n = entries.length - from;
    const tailOk = n > 0 && entries.slice(from).every((e, k) => original[original.length - n + k] === e);
    autoFrom = tailOk ? from : entries.length;
    index = entries.length ? Math.min(Math.max(Number(st.index) || 0, 0), entries.length - 1) : -1;
    // The state key is written right away and the queue a little later; after a crash in between, find the song.
    const curKey = Array.isArray(st.cur) ? st.cur[0] : null;
    if (curKey && entries[index]?.track.key !== curKey) {
      const i = entries.findIndex((e) => e.track.key === curKey);
      if (i >= 0) index = i;
    }
    autoFrom = restoredAutoFrom(entries.length, entries.length - autoFrom, index);
  } catch (e) {
    console.warn('[player] could not restore queue', errorMessage(e));
    entries = [];
    original = [];
    index = -1;
    autoFrom = 0;
  }
  const current = entries[index]?.track ?? null;
  const shownKey = S().current?.key;
  playerStore.setState({ queue: entries.map((e) => e.track), index, autoFrom, current });
  if (!st.cur || current?.key !== shownKey)
    setProgress(current ? (kv.getNumber(POSITION_KEY) ?? 0) : 0, current?.durationMs ?? 0);
  if (migrated) {
    persistQueueNow();
    persistState();
    kv.remove(LEGACY_QUEUE_KEY);
  }
}

restoreHead();

AppState.addEventListener('change', (state) => {
  if (state === 'active' && windowDirty) syncWindow();
  if (state === 'active' && retryCastNetwork) void restoreCast();
  // A timer that ran out while paused in the background had no clock; end it now.
  if (state === 'active') tickSleep();
  if (state !== 'active') {
    savePosition();
    if (persistTimer) flushQueuePersist();
  }
});

/** Re-resolve URIs of queued tracks (server URL changed, download finished/removed). */
export function refreshQueueTracks() {
  // First startup already resolves the entire queue against the freshly loaded library index.
  if (!restored) {
    restoreQueue();
    syncWindow();
    return;
  }
  const ctx = currentCtx();
  let changed = false;
  for (const e of entries) {
    const r = resolveTrack(e.track, ctx);
    if (r !== e.track) {
      e.track = r;
      changed = true;
    }
  }
  if (changed) publishQueue();
  // Re-checks the pre-buffered slot against the current URL and token (no-op when nothing differs).
  syncWindow();
}

/** Drop every queue entry whose track key is in `keys` (e.g. deleted local files). */
export function removeKeysFromQueue(keys: ReadonlySet<string>) {
  restoreQueue();
  if (!entries.some((e) => keys.has(e.track.key))) return;
  const curUid = entries[index]?.uid;
  const curRemoved = !!entries[index] && keys.has(entries[index].track.key);
  const firstAfter = entries.slice(index).find((e) => !keys.has(e.track.key))?.uid;
  autoFrom = entries.slice(0, autoFrom).filter((e) => !keys.has(e.track.key)).length;
  entries = entries.filter((e) => !keys.has(e.track.key));
  original = original.filter((e) => !keys.has(e.track.key));
  if (!entries.length) return stopAll();
  if (curRemoved) {
    const ni = entries.findIndex((e) => e.uid === firstAfter);
    index = ni >= 0 ? ni : 0;
    publishQueue();
    if (natReady || wantPlay) load(index, wantPlay);
    return;
  }
  index = entries.findIndex((e) => e.uid === curUid);
  publishQueue();
  syncWindow();
}

/**
 * The saved server is another kind now (or another Subsonic login): the queue's server songs belong to the one before (their ids mean nothing
 * here), so they leave it; downloads and on-device songs stay. The song playing counts: its stream was the old server's.
 */
export function dropServerSongs() {
  restoreQueue();
  const keys = new Set(entries.filter((e) => e.track.origin === 'remote' && !playsOffline(e.track)).map((e) => e.track.key));
  if (keys.size) removeKeysFromQueue(keys);
}

settingsStore.subscribe((s, prev) => {
  // Another Subsonic server (or login) makes the same kind of ids, so a change of login counts too.
  if (s.serverKind !== prev.serverKind || identityOfSettings(s) !== identityOfSettings(prev)) dropServerSongs();
});

/** Replaces the info (title, artist, …) of queued tracks with newer copies; playback is untouched. */
export function updateQueueTracks(fresh: ReadonlyMap<string, AppTrack>) {
  restoreQueue();
  if (!entries.some((e) => fresh.has(e.track.key))) return;
  // In place: `original` holds the same Entry objects as `entries` (shuffle and playNext rely on that).
  for (const e of entries) {
    const t = fresh.get(e.track.key);
    if (t) e.track = resolveTrack(t);
  }
  publishQueue();
}

// --- Google Cast output ---------------------------------------------------------------------

type CastStatus = {
  playerState: string;
  idleReason?: string;
  currentTime?: number;
  mediaSessionId: number;
  currentItemId?: number;
  loadingItemId?: number;
  extendedStatus?: { playerState?: string };
  media?: { contentId: string; duration?: number; customData?: { owner: string; uid: number } };
  items?: { itemId: number; media?: CastStatus['media'] }[];
};

/** What moved the queue to a song. None: the person chose it, or it is the one they are casting. */
type CastMove = 'next' | 'previous' | 'ended';

type CastSession = {
  owner: string;
  clock: CastClock;
  revision: number;
  current?: CastMedia;
  next?: CastMedia;
  nextItem?: number;
  preloadFailedUid?: number;
  /** Songs found impossible to cast, not to be prepared ahead again. A song re-resolved (downloaded) is a new object. */
  uncastable: WeakSet<AppTrack>;
  mediaSession?: number;
  /** Waiting for the receiver to answer LOAD. */
  loading: boolean;
  /** The receiver has begun this song. Until then it still fetches it, and takes no commands. */
  started: boolean;
  /** Seconds asked for before the song had begun. */
  pendingSeek?: number;
  preloading: boolean;
  polling: boolean;
  timer?: ReturnType<typeof setInterval>;
  sleepVolume?: number;
  bufferingSince?: number;
  surface?: string;
};

function castTask(session: CastSession, fn: () => Promise<void>) {
  castWork = castWork.then(async () => {
    if (casting === session) await fn();
  }).catch(() => {
    if (casting === session) void finishCast('lost');
  });
}

let castOutputChanging = false;

async function detachPhoneForCasting() {
  const phone = nat;
  castOutputChanging = true;
  try {
    await releasePhoneForCast(
      async () => { if (phone && hasUsbSound) await detachUsbForExternalOutput(phone); },
      () => publishUsbReport(),
      destroyNative,
    );
  } finally {
    castOutputChanging = false;
  }
}

export async function selectCastDevice(device: CastDevice, roomBusy = false): Promise<void> {
  const native = nativeCast;
  if (!native || castStore.getState().busy) return;
  if (roomDispatch || roomBusy) {
    castStore.setState({ error: 'Leave the listening room before casting.' });
    return;
  }
  restoreQueue();
  if (!entries[index]) {
    castStore.setState({ error: 'Choose a song before casting.' });
    return;
  }
  if (casting) await finishCast('phone');
  skipTail();
  castStore.setState({ busy: true, error: null });
  try {
    forgetCastResume();
    await native.connect(device.id);
    if (!entries[index] || roomDispatch) {
      await native.disconnect(null);
      throw new Error('Start a song outside the listening room to cast.');
    }
    // Native may have gone on to the next song with its event still on the way: the position must be this song's.
    catchUpNative();
    const position = livePositionMs();
    const song = entries[index]?.uid;
    const playing = isActive();
    await Promise.resolve(nat?.pause());
    clearWatchdog();
    cancelNetworkRetry();
    try {
      await detachPhoneForCasting();
      if (!entries[index] || roomDispatch) throw new Error('Start a song outside the listening room to cast.');
    } catch (error) {
      await native.disconnect(null).catch(() => undefined);
      throw error;
    }
    const session: CastSession = {
      owner: randomUUID(),
      clock: { position, duration: entries[index].track.durationMs, state: 'LOADING', at: Date.now() },
      revision: 0, loading: false, started: false, preloading: false, polling: false, uncastable: new WeakSet(),
    };
    casting = session;
    castStore.setState({ name: device.name });
    load(index, playing, entries[index].uid === song ? position : 0);
    watchCast(session);
  } catch (error) {
    castStore.setState({ error: error instanceof Error ? error.message : 'Could not connect to the Cast device.' });
  } finally {
    castStore.setState({ busy: false });
  }
}

type CastResumeTrack = { key: string; expires: number; contentId: string; relayed?: boolean };
type CastResume = { owner: string; base: string; current: CastResumeTrack; next?: CastResumeTrack };

function forgetCastResume() {
  retryCastNetwork?.remove();
  retryCastNetwork = undefined;
  kv.remove(CAST_RESUME);
  nativeCast?.forget();
}

function saveCastResume(session: CastSession) {
  const save = (media?: CastMedia): CastResumeTrack | undefined => {
    const entry = entries.find((e) => e.uid === media?.customData.uid);
    return entry && media?.expires ? { key: entry.track.key, expires: media.expires, contentId: media.contentId, relayed: media.relayed } : undefined;
  };
  const current = save(session.current);
  if (current) {
    kv.set(CAST_RESUME, JSON.stringify({ owner: session.owner, base: getServerBase(), current, next: save(session.next) }));
  } else kv.remove(CAST_RESUME);
}

function watchCast(session: CastSession) {
  const native = nativeCast;
  if (!native) return;
  session.timer = setInterval(() => {
    if (casting !== session) return;
    if (!session.loading && !session.polling && session.current) {
      session.polling = true;
      void native.command('GET_STATUS', null)
        .catch(() => { if (casting === session) void finishCast('lost'); })
        .finally(() => { session.polling = false; });
    }
    if (session.clock.state === 'PLAYING' && !seekGuard) setProgress(livePositionMs(), session.clock.duration);
    tickSleep();
  }, 750);
}

export async function restoreCast(roomBusy = false) {
  const native = nativeCast;
  const raw = kv.getString(CAST_RESUME);
  if (!native || !raw || casting || castStore.getState().busy || roomBusy || roomDispatch || isActive()) return;
  if (AppState.currentState === 'background') return;
  restoreQueue();
  const head = entries[index]?.uid;
  let opened = false;
  try {
    const saved = JSON.parse(raw) as CastResume;
    const valid = (track?: CastResumeTrack) => track && track.expires * 1000 > Date.now();
    if (saved.base !== getServerBase() || (!valid(saved.current) && !valid(saved.next))) {
      forgetCastResume();
      return;
    }
    castStore.setState({ busy: true });
    const device = await native.resume(saved.owner);
    if (!device) return;
    opened = true;
    const data = JSON.parse(device.status) as { type: string; status?: CastStatus[] };
    const status = data.status?.[0];
    const remote = status?.media;
    const candidate = [saved.current, saved.next].find((song) => valid(song) && song?.contentId === remote?.contentId);
    const at = entries.findIndex((entry) => entry.track.key === candidate?.key);
    if (!candidate || !remote || !status || at < 0 || entries[index]?.uid !== head || isActive() || roomDispatch) {
      await native.disconnect(null);
      forgetCastResume();
      return;
    }
    await detachPhoneForCasting();
    if (entries[index]?.uid !== head || roomDispatch || !entries[at]) {
      await native.disconnect(null);
      return;
    }
    const entry = entries[at];
    const makeMedia = (target: Entry, song: CastResumeTrack): CastMedia => ({
      contentId: song.contentId, expires: song.expires, relayed: song.relayed, streamType: 'BUFFERED', contentType: target.track.mimeType,
      duration: target.track.durationMs / 1000, customData: { owner: saved.owner, uid: target.uid },
      metadata: { metadataType: 3, title: target.track.title, artist: target.track.artist, albumName: target.track.album },
      revoke() {},
    });
    index = at;
    resetTrackCounters();
    const position = (status.currentTime ?? 0) * 1000;
    wantPlay = status.playerState === 'PLAYING' || status.playerState === 'BUFFERING';
    const session: CastSession = {
      owner: saved.owner,
      clock: { position, duration: entry.track.durationMs, state: status.playerState, at: Date.now() },
      revision: 0, loading: false, started: true, preloading: false, polling: false, uncastable: new WeakSet(),
      current: makeMedia(entry, candidate), mediaSession: status.mediaSessionId,
    };
    const next = saved.next;
    const queued = next && next !== candidate && status.items?.find((item) => item.media?.contentId === next.contentId);
    const upcoming = queued && entries.find((e) => e.track.key === next.key && e.uid !== entry.uid);
    if (upcoming && next && queued) {
      session.next = makeMedia(upcoming, next);
      session.nextItem = queued.itemId;
    }
    retryCastNetwork?.remove();
    retryCastNetwork = undefined;
    casting = session;
    publishIndex({ error: null });
    castStore.setState({ name: device.name, error: null });
    watchCast(session);
    if (candidate.relayed) {
      // The former relay was scoped to its connection. Re-issue the source on the current Wi-Fi address.
      load(index, wantPlay, position);
    } else applyCastStatus(data);
  } catch (error) {
    if (opened) await native.disconnect(null).catch(() => undefined);
    if (error instanceof Error && /unavailable|another sender|playback ended/i.test(error.message)) forgetCastResume();
  } finally {
    castStore.setState({ busy: false });
  }
}

function watchCastReconnect() {
  retryCastNetwork?.remove();
  const tryOnWifi = (state: NetState) => {
    if (state.isConnected && state.type === 'WIFI') void restoreCast();
  };
  const listener = addNetworkStateListener(tryOnWifi);
  // A brief drop may have changed the Wi-Fi network before TCP detected the loss.
  const timer = setTimeout(() => void getNetworkStateAsync().then(tryOnWifi).catch(() => undefined), 2_000);
  retryCastNetwork = { remove() { clearTimeout(timer); listener.remove(); } };
}

async function finishCast(reason: 'phone' | 'lost' | 'empty' | 'error', message?: string) {
  const session = casting;
  if (!session || !nativeCast) return;
  castOutputChanging = true;
  casting = undefined;
  clearInterval(session.timer);
  const handoff = castHandoff(session.clock, Date.now(), reason === 'phone' ? 'phone' : 'lost');
  const position = reason === 'phone' ? seekGuard?.ms ?? handoff.position : handoff.position;
  const playing = reason === 'phone' && wantPlay && (handoff.playing || session.loading || !session.started || session.clock.state === 'BUFFERING');
  const uid = entries[index]?.uid;
  const reconnect = reason === 'lost' && !message && !!kv.getString(CAST_RESUME);
  if (!reconnect) forgetCastResume();
  castStore.setState({ busy: true });
  let stopped = false;
  try {
    if (reason !== 'lost' && session.sleepVolume !== undefined) {
      await nativeCast.command('SET_VOLUME', session.sleepVolume).catch(() => undefined);
    }
    await nativeCast.disconnect(reason === 'lost' ? null : session.owner);
    stopped = reason !== 'lost';
  } catch {
    // The receiver may still be playing. Keep the phone paused.
  } finally {
    castOutputChanging = false;
    castStore.setState({ name: null, busy: false, error: message ?? (stopped ? null : 'Cast connection ended. Playback is paused on this phone.') });
  }
  if (reconnect) watchCastReconnect();
  if (reason !== 'empty' && uid !== undefined && entries[index]?.uid === uid) {
    pushSound();
    load(index, stopped && playing, position, reconnect);
    if (!stopped || message) playerStore.setState({ error: castStore.getState().error });
  }
}

export const stopCasting = () => finishCast('phone');

function publishCastSurface(track: AppTrack, duration: number, position: number, state: string) {
  const session = casting;
  if (!session) return;
  const shown = shownCastState(state, wantPlay);
  const signature = JSON.stringify([track.key, duration, position, shown]);
  if (signature === session.surface) return;
  session.surface = signature;
  const artwork = resolveTrack(track).artworkUri;
  const image = lockArtwork(artwork, () => {
    if (casting && entries[index]?.track.key === track.key) {
      const clock = casting.clock;
      casting.surface = undefined;
      publishCastSurface(track, clock.duration, castPosition(clock, Date.now()), clock.state);
    }
  });
  nativeCast?.surface(track.key, track.title, track.artist, duration, position, shown, image ?? null);
}

/** A connected session with no song on the receiver: the one here couldn't be cast. */
function castHeld(): boolean {
  return !!casting && !casting.current && !casting.loading;
}

/** The song after `i` on the way Cast plays the queue. */
function forwardFrom(i: number): number | null {
  return nextIndexIn(i, entries.length, S().repeat === 'all', offlinePlayable());
}

/**
 * Where to look next when `song` can't be cast. Past the last song it goes round, as Next does (a queue that ran out
 * by itself stops there); with nothing castable before it, Previous returns to the song it left.
 */
function castStep(song: Entry, move: CastMove, left: Entry | undefined): Entry | null {
  const i = entries.indexOf(song);
  if (i < 0) return null;
  if (move === 'previous') {
    const pi = prevIndexOf(i);
    return pi === null ? (left ?? null) : entries[pi];
  }
  let ni = forwardFrom(i);
  if (ni === null) {
    ni = firstIndex();
    if (move === 'ended') wantPlay = false;
  }
  return ni === null ? null : entries[ni];
}

/** Shows `song` as the one being loaded, after stepping over one that can't be cast. */
function showCastTarget(session: CastSession, song: Entry) {
  const at = entries.indexOf(song);
  if (at < 0) return;
  index = at;
  resetTrackCounters();
  session.clock = { position: 0, duration: song.track.durationMs, at: Date.now(), state: 'LOADING' };
  setProgress(0, song.track.durationMs);
  savePersonalPosition(0);
  publishIndex();
  publishCastSurface(song.track, song.track.durationMs, 0, 'LOADING');
}

/** Stays connected on a song that can't be cast, paused, with the receiver silent. */
async function holdCast(session: CastSession, song: Entry, position: number, message: string, stale: () => boolean) {
  // Still `loading`: the receiver's answer to STOP must not read as the end of playback.
  if (session.current) await nativeCast?.command('STOP', null).catch(() => undefined);
  if (stale()) return;
  if (entries.indexOf(song) !== index) showCastTarget(session, song);
  session.current?.revoke();
  session.next?.revoke();
  session.current = undefined;
  session.next = undefined;
  session.nextItem = undefined;
  session.mediaSession = undefined;
  session.loading = false;
  wantPlay = false;
  session.clock = { position, duration: song.track.durationMs, at: Date.now(), state: 'PAUSED' };
  setProgress(position, song.track.durationMs);
  saveCastResume(session);
  publishIndex({ isPlaying: false, isBuffering: false, error: message, errorId: S().errorId + 1 });
  publishCastSurface(song.track, song.track.durationMs, position, 'PAUSED');
}

/**
 * Loads `entry` on the receiver. A song that can't be cast is stepped over when the queue moved there (`move`: Next,
 * Previous, the song before it ending); one chosen by hand is never swapped for another.
 */
function loadCast(entry: Entry, position: number, playing: boolean, move?: CastMove, left?: Entry) {
  const session = casting;
  const native = nativeCast;
  if (!session || !native) return;
  const revision = ++session.revision;
  session.loading = true;
  session.started = false;
  session.pendingSeek = undefined;
  session.bufferingSince = undefined;
  session.clock = { position, duration: entry.track.durationMs, at: Date.now(), state: 'LOADING' };
  lastTimeS = position / 1000;
  setProgress(position, entry.track.durationMs);
  savePersonalPosition(position);
  publishIndex({ isPlaying: playing, isBuffering: true, error: null });
  publishCastSurface(entry.track, entry.track.durationMs, position, 'LOADING');
  castTask(session, async () => {
    const stale = () => casting !== session || session.revision !== revision;
    if (stale()) return;
    let result;
    try {
      result = await findCastable(entry, {
        prepare: (song) => {
          if (song !== entry) showCastTarget(session, song);
          return castMedia(song.track, sourceOf(song.track), session.owner, song.uid);
        },
        step: (song) => (move ? castStep(song, move, left) : null),
        stale,
      });
    } catch (error) {
      if (!stale()) void finishCast('error', error instanceof Error ? error.message : 'Could not prepare the song for Cast.');
      return;
    }
    if (!result || stale()) { result?.found?.media.revoke(); return; }
    const { found, skipped, reason } = result;
    for (const song of skipped) session.uncastable.add(song.track);
    if (!found) {
      const message = skipped.length > 1 ? 'None of the songs in the queue can be cast' : `“${entry.track.title}” can't be cast: ${reason?.message}`;
      await holdCast(session, entry, position, message, stale);
      return;
    }
    const { song, media } = found;
    session.uncastable.delete(song.track);
    if (skipped.length) castStore.setState({ notice: { text: skippedNotice(skipped.map((s) => s.track.title)) } });
    const from = song === entry ? position : 0;
    const previous = session.current;
    session.next?.revoke();
    session.current = media;
    session.next = undefined;
    session.nextItem = undefined;
    session.preloadFailedUid = undefined;
    session.mediaSession = undefined;
    try {
      const data = await native.load(JSON.stringify(media), from / 1000, wantPlay).catch(() => null);
      if (!data) {
        if (!stale()) void finishCast('error', 'The Cast device could not load this song. Check its network connection and audio format.');
        return;
      }
      if (stale()) return;
      session.loading = false;
      saveCastResume(session);
      applyCastStatus(JSON.parse(data));
    } finally {
      previous?.revoke();
    }
  });
}

function sendCastCommand(command: string, value: number | null = null) {
  const session = casting;
  if (!session || !nativeCast) return;
  if (!session.started) {
    // Refused by a receiver that is still loading: `castStarted` sends what is wanted by then.
    if (command === 'SEEK' && value !== null) {
      session.pendingSeek = value;
      session.clock = { ...session.clock, position: value * 1000 };
    }
    // The notification follows what was just pressed, without waiting for the receiver's next status.
    const track = entries[index]?.track;
    if (track) publishCastSurface(track, session.clock.duration, session.clock.position, session.clock.state);
    return;
  }
  const revision = session.revision;
  const native = nativeCast;
  castTask(session, async () => {
    if (revision === session.revision && session.current) await native.command(command, value);
  });
}

/** The song to hand the receiver ahead of time: the next one not known to be uncastable. */
function preloadTarget(session: CastSession): Entry | undefined {
  if (!chainsNext(sleepTimer()) || S().repeat === 'one') return;
  const seen = new Set([index]);
  for (let i = forwardFrom(index); i !== null && !seen.has(i); i = forwardFrom(i)) {
    if (!session.uncastable.has(entries[i].track)) return entries[i];
    seen.add(i);
  }
}

/** The first sign of the song itself on the receiver: catch up with what was pressed while it loaded. */
function castStarted(session: CastSession, playing: boolean) {
  session.started = true;
  const seek = session.pendingSeek;
  session.pendingSeek = undefined;
  if (seek !== undefined) {
    guardSeek(seek * 1000);
    sendCastCommand('SEEK', seek);
  }
  if (playing !== wantPlay) {
    lastCommandAt = Date.now();
    sendCastCommand(wantPlay ? 'PLAY' : 'PAUSE');
  }
}

function syncCastQueue() {
  const session = casting;
  const native = nativeCast;
  if (!session || !native || !session.current || session.loading || !session.started || session.preloading) return;
  const entry = preloadTarget(session);
  if (session.next?.customData.uid === entry?.uid || (entry && session.preloadFailedUid === entry.uid)) return;
  const revision = session.revision;
  let rejected = false;
  session.preloading = true;
  castTask(session, async () => {
    try {
      if (session.revision !== revision) return;
      if (session.nextItem !== undefined) await native.removeNext(session.nextItem);
      session.next?.revoke();
      session.next = undefined;
      session.nextItem = undefined;
      saveCastResume(session);
      if (!entry) return;
      const media = await castMedia(entry.track, sourceOf(entry.track), session.owner, entry.uid).catch((error: unknown) => {
        if (error instanceof UncastableError) {
          session.uncastable.add(entry.track);
          rejected = true;
        }
        return undefined;
      });
      if (!media) return;
      if (casting !== session || session.revision !== revision || preloadTarget(session)?.uid !== entry.uid) {
        media.revoke();
        return;
      }
      session.next = media;
      const response = await native.queueNext(JSON.stringify(media), null).catch(() => null);
      // The transition can arrive unsolicited while QUEUE_INSERT is still in flight.
      if (casting !== session || session.revision !== revision || session.next !== media) return;
      if (!response) {
        session.next = undefined;
        media.revoke();
        session.preloadFailedUid = entry.uid;
        return;
      }
      const data = JSON.parse(response) as { status?: CastStatus[] };
      const item = data.status?.[0]?.items?.find((item) => item.media?.contentId === media.contentId);
      session.nextItem = item?.itemId;
      saveCastResume(session);
    } finally {
      session.preloading = false;
      // Prepare the song after the one that can't be cast, so the change to it stays gapless.
      if (rejected) syncCastQueue();
    }
  });
}

const CAST_STUCK = 'The Cast device could not finish loading this song.';
const CAST_REFUSED = 'The Cast device could not play this song.';

function applyCastStatus(data: { type: string; status?: CastStatus[] }) {
  const session = casting;
  if (!session || session.loading) return;
  if (data.type === 'LOAD_FAILED' && session.current && !session.started) {
    void finishCast('error', CAST_REFUSED);
    return;
  }
  if (data.type !== 'MEDIA_STATUS') return;
  const current = session.current;
  const status = data.status?.[0];
  if (!current) return;
  if (!status) {
    if (session.mediaSession !== undefined) void finishCast('lost');
    return;
  }
  const phase = castPhase(status, session.started);
  if (phase === 'loading') {
    // May still describe the song before this one, so nothing else in it counts yet.
    const at = Date.now();
    session.bufferingSince ??= at;
    if (at - session.bufferingSince > CONVERT_LOAD_MS) {
      void finishCast('error', CAST_STUCK);
      return;
    }
    const track = entries[index]?.track;
    if (!track) return;
    const { position, duration } = session.clock;
    session.clock = { position, duration, state: 'LOADING', at };
    curLoaded = false;
    publishPlaybackStatus({ playing: false, isBuffering: true, isLoaded: false,
      currentTime: position / 1000, duration: duration / 1000 }, position, track);
    publishCastSurface(track, duration, position, 'LOADING');
    return;
  }
  if (phase === 'error') {
    void finishCast('error', CAST_REFUSED);
    return;
  }
  const item = status.items?.find((item) => item.itemId === status.currentItemId);
  const media = item?.media ?? status.media;
  const next = session.next;
  const at = Date.now();
  const uid = media?.customData?.owner === session.owner ? media.customData.uid : undefined;
  // A repeated song can get the same signed URL. Its queue item or owner marker identifies the advance.
  if (next && (uid === next.customData.uid ||
    (media?.contentId === next.contentId && next.contentId !== current.contentId) ||
    (status.currentItemId !== undefined && status.currentItemId === session.nextItem))) {
    const upcoming = entries.findIndex((entry) => entry.uid === next.customData.uid);
    if (upcoming < 0) { void finishCast('lost'); return; }
    const passed: string[] = [];
    for (let i = forwardFrom(index), n = 0; i !== null && i !== upcoming && n < entries.length; i = forwardFrom(i), n++) {
      if (session.uncastable.has(entries[i].track)) passed.push(entries[i].track.title);
    }
    if (passed.length) castStore.setState({ notice: { text: skippedNotice(passed) } });
    current.revoke();
    index = upcoming;
    session.current = next;
    session.next = undefined;
    session.nextItem = undefined;
    saveCastResume(session);
    resetTrackCounters();
    publishIndex({ error: null });
  } else if ((media && (media.contentId !== current.contentId || (media.customData && media.customData.owner !== session.owner))) ||
      (!media && session.mediaSession !== undefined && status.mediaSessionId !== session.mediaSession)) {
    void finishCast('lost', 'Another sender changed playback on the Cast device.');
    return;
  }
  session.mediaSession = status.mediaSessionId;
  if (status.playerState === 'IDLE') {
    session.clock = { ...session.clock, state: 'IDLE', at };
    if (phase === 'finished') onNativeFinished();
    else void finishCast('lost', 'Playback ended on the Cast device.');
    return;
  }
  const track = entries[index]?.track;
  if (!track) return;
  const duration = (media?.duration ?? track.durationMs / 1000) * 1000;
  const position = status.currentTime === undefined ? castPosition(session.clock, at) : Math.max(0, status.currentTime * 1000);
  const state = status.playerState;
  session.clock = { duration, position, state, at };
  const playing = state === 'PLAYING';
  if (!session.started) castStarted(session, state !== 'PAUSED');
  if (seekGuard && (Math.abs(position - seekGuard.ms) < SEEK_TOLERANCE_MS || at > seekGuard.until)) seekGuard = null;
  if (!seekGuard) setProgress(position, duration);
  const buffering = state === 'BUFFERING' || state === 'LOADING';
  session.bufferingSince = buffering ? session.bufferingSince ?? at : undefined;
  if (session.bufferingSince && at - session.bufferingSince > CONVERT_LOAD_MS) {
    void finishCast('error', CAST_STUCK);
    return;
  }
  curLoaded = !buffering;
  if (!buffering && at - lastCommandAt > 1000) wantPlay = playing;
  publishPlaybackStatus({ playing, isBuffering: buffering, isLoaded: !buffering,
    currentTime: position / 1000, duration: duration / 1000 }, position, track);
  publishCastSurface(track, duration, position, state);
  syncCastQueue();
}

nativeCast?.addListener('castMessage', ({ channel, json }) => {
  if (channel === MEDIA) applyCastStatus(JSON.parse(json));
});
nativeCast?.addListener('castLost', () => { void finishCast('lost'); });
nativeCast?.addListener('castControl', ({ command, position }) => {
  if (!casting) return;
  if (command === 'play') play();
  if (command === 'pause') pause();
  if (command === 'next') next();
  if (command === 'previous') previous();
  if (command === 'seek') seekTo(position);
  if (command === 'stop') { pause(); void finishCast('phone'); }
});

// --- Public imperative API -------------------------------------------------------------------

const isActive = () => wantPlay || S().isPlaying;

function play() {
  if (index < 0 || !entries[index]) return;
  // While still paused: a sleep timer that ran out meanwhile ends now instead of cutting this play off.
  if (!isActive()) tickSleep();
  if (!casting && nativeCast && kv.getString(CAST_RESUME)) forgetCastResume();
  if (casting) {
    wantPlay = true;
    lastCommandAt = Date.now();
    if (!casting.loading && (casting.clock.state === 'IDLE' || !casting.current)) load(index, true, livePositionMs());
    else sendCastCommand('PLAY');
    return;
  }
  errorStreak = 0;
  if (!nat || !natReady || natBroken) {
    load(index, true, own.positionMs);
    return;
  }
  wantPlay = true;
  lastCommandAt = Date.now();
  started = false;
  activateLockScreen(entries[index].track);
  startNative();
  armWatchdog();
  playerStore.setState({ isPlaying: true, error: null });
  // A restored queue on its last song: have the autoplay songs ready before it ends.
  scheduleAutoplay();
}

function pause() {
  cancelNetworkRetry();
  wantPlay = false;
  // Recorded here, not only by the next status event: a resume after the deadline must lapse the timer, not fire it.
  sleepWasActive = false;
  lastCommandAt = Date.now();
  clearWatchdog();
  if (casting) sendCastCommand('PAUSE');
  else nat?.pause();
  playerStore.setState({ isPlaying: false, isBuffering: false });
  savePosition();
}

function guardSeek(ms: number) {
  seekGuard = { ms, until: Date.now() + SEEK_SETTLE_MS };
}

/**
 * The song playing now streams converted from a Navidrome or Jellyfin server: that stream is progressive, so a seek
 * would restart the song (not Original quality, see `seekBlockedOnConverted`). Judged by the URL the slot was loaded
 * with, so a quality change made since doesn't matter to the song that is already playing.
 */
function seekBlocked(): boolean {
  if (casting) return false;
  const cur = entries[index]?.track;
  if (!cur) return false;
  return seekBlockedOnConverted(currentUri(cur), cur, settingsStore.getState().serverKind ?? 'blednify');
}

/** The converted stream `uri` of song `t` can be started at a place (so a seek is a reload, `reloadAt`). */
function canStartAt(uri: string, t: AppTrack): boolean {
  return streamStartMs(2_000, uri, t, settingsStore.getState().serverKind ?? 'blednify', subsonicSeeksByOffset()) > 0;
}

/**
 * Seeks a stream that can't be sought by loading it again at `ms` (`load` asks the server to start there). Same song,
 * same play state; the window behind and ahead is rebuilt around it, so the next song is still gapless. What has been
 * heard of the song so far (recent, scrobble, play count) carries over: a seek is not a new listen.
 */
function reloadAt(ms: number) {
  const kept = { listenedMs, recorded, heardMs, counted, announced };
  load(index, isActive(), ms);
  ({ listenedMs, recorded, heardMs, counted, announced } = kept);
}

/** The stream (or file) the current song was loaded with. */
function currentUri(cur: AppTrack): string | undefined {
  const slotKey = natReady ? natUris[advancingTo?.ci ?? natCur] : undefined;
  return slotKey ? slotKey.split('\n')[0] : sourceOf(cur)?.uri;
}

/**
 * The quality the song `key` was started at (kbps; null = Original), judged by the URL it was loaded with, not the
 * setting as it is now. undefined when `key` isn't the song playing, so the caller falls back to the setting.
 */
export function startedKbps(key: string): number | null | undefined {
  if (tail && S().current?.key === key) return uriKbps(tail.uri);
  const cur = entries[index]?.track;
  if (!cur || cur.key !== key) return undefined;
  const uri = currentUri(cur);
  return uri ? uriKbps(uri) : undefined;
}

/**
 * Seeks the current song; false when the seek was ignored because that song's stream can't be sought (the caller says why).
 * A converted Navidrome stream is started again at the place (`timeOffset`, see `reloadAt`); a converted stream of a
 * server that can't do that (Jellyfin's progressive one, another Subsonic server) ignores the seek, which would
 * otherwise restart the song.
 */
function seekTo(ms: number): boolean {
  if (tail) {
    // The bar on screen is the ending song's: go back to it, at that place.
    const at = S().index;
    load(at, isActive(), Math.max(0, Math.min(ms, tail.durationMs)));
    return true;
  }
  const dur = own.durationMs;
  if (casting) {
    const target = Math.max(0, dur > 0 ? Math.min(ms, dur) : ms);
    if (castHeld()) {
      casting.clock = { ...casting.clock, position: target };
      setProgress(target, dur);
      savePosition();
      return true;
    }
    guardSeek(target);
    lastTimeS = target / 1000;
    lastCommandAt = Date.now();
    setProgress(target, dur);
    sendCastCommand('SEEK', target / 1000);
    savePosition();
    return true;
  }
  // Back to the very start (Previous, a restart) is a fresh request, not a seek into the stream; on a stream that
  // starts part-way it is a reload, since native's 0 is where that stream starts.
  if (ms <= 1_000 && streamOffsetMs > 0) {
    reloadAt(0);
    return true;
  }
  if (ms > 1_000 && seekBlocked()) {
    const cur = entries[index]?.track;
    const uri = cur ? currentUri(cur) : undefined;
    if (!cur || !uri || !canStartAt(uri, cur)) return false;
    // Not into the last second: the server would answer an empty stream and the song would end at once.
    reloadAt(Math.max(0, dur > 1_500 ? Math.min(ms, dur - 1_500) : ms));
    return true;
  }
  const target = Math.max(0, dur > 0 ? Math.min(ms, dur) : ms);
  setProgress(target, dur);
  guardSeek(target);
  lastTimeS = target / 1000;
  if (nat && natReady && !natBroken) {
    if (curLoaded) void nat.seekTo(target / 1000).catch(() => undefined);
    else pendingSeekMs = target;
  }
  savePosition();
  return true;
}

/**
 * A seek that came from outside the app (lock screen, notification, Android Auto, a media key, the browser's media
 * session). Native shows the session the song's own clock (`inSong`, see `setSeekRelay`), so its `ms` is a place in the
 * song; the browser's media session still counts from where the loaded stream starts, which after a reload at an offset
 * is not the song's start. It takes the same path as a seek in the app, so a stream that can't be sought is reloaded at
 * the place or the seek ignored.
 */
function seekFromOutside(ms: number, inSong = false) {
  if (index < 0 || !Number.isFinite(ms)) return;
  skipTail();
  seekTo(Math.max(0, ms) + (inSong ? 0 : streamOffsetMs));
}

function next() {
  // A lock-screen / media-key skip JS hasn't heard about yet must count, not be overwritten by this one.
  catchUpNative();
  // Mid-crossfade the next song is playing already: only the screen has to move on.
  if (tail) return skipTail();
  const playing = isActive();
  // Offline, Next goes to the next song that plays (like the native window does), not into a streamed one.
  const ni = nextIndex();
  if (ni === null) {
    // Next on the last song wraps to the first one (offline: the first downloaded one) and keeps playing; only a
    // song ending on its own stops there.
    const first = firstIndex();
    if (first !== null) {
      savePersonalPosition(0);
      load(first, playing, 0, false, 'next');
    }
    return;
  }
  // After a JS skip whose event hasn't arrived yet, native is already on `advancingTo.ci`.
  const slot = advancingTo?.ci ?? natCur;
  if (nat && natReady && !natBroken && natUids[slot + 1] === entries[ni].uid && nat.trackCount === natUids.length) {
    // Already pre-buffered natively: let native advance; `onNativeIndex` finalizes state.
    index = ni;
    advancingTo = { ci: slot + 1, until: Date.now() + 2_000 };
    nat.next();
    resetTrackCounters();
    lastCommandAt = Date.now();
    setProgress(0, entries[ni].track.durationMs);
    publishIndex();
    return;
  }
  load(ni, playing, 0, false, 'next');
}

function previous() {
  // Like `next`: a lock-screen / media-key skip JS hasn't heard about yet must count.
  catchUpNative();
  if (index < 0) return;
  if (tail) {
    // The ending song is on screen, far past the restart threshold: play it again from the start.
    seekTo(0);
    return;
  }
  // Offline, Previous steps over streamed songs (like Next), so it doesn't fail into one and bounce forward again.
  // On a song Cast couldn't load there is nothing to restart: go back.
  const pi = !castHeld() && livePositionMs() > RESTART_THRESHOLD_MS ? null : prevIndexOf(index);
  if (pi === null) {
    seekTo(0);
    return;
  }
  load(pi, isActive(), 0, false, 'previous');
}

function playTracks(tracks: AppTrack[], startIndex?: number, opts?: { shuffle?: boolean; radio?: boolean }) {
  if (!tracks.length) return;
  const list = tracks.map(toEntry);
  const shuffle = opts?.shuffle ?? S().shuffle;
  original = list;
  errorStreak = 0;
  radio = !!opts?.radio;
  if (radio) playerStore.setState({ repeat: 'off' });
  // A new context: autoplay (if it runs out) follows this one.
  autoFrom = list.length;
  autoSeed = null;
  autoEmptyUntil = 0;
  queueGen++;
  if (shuffle) {
    const start = startIndex ?? Math.floor(Math.random() * list.length);
    const first = list[Math.min(Math.max(start, 0), list.length - 1)];
    entries = [first, ...shuffled(list.filter((e) => e !== first))];
    index = 0;
  } else {
    entries = list.slice();
    index = Math.min(Math.max(startIndex ?? 0, 0), list.length - 1);
  }
  publishQueue({ shuffle, error: null });
  load(index, true);
}

function playNext(tracks: AppTrack[]) {
  if (!tracks.length) return;
  if (!entries.length) return playTracks(tracks, 0);
  const add = tracks.map(toEntry);
  const cur = entries[index];
  entries = [...entries.slice(0, index + 1), ...add, ...entries.slice(index + 1)];
  const oi = original.indexOf(cur);
  original = [...original.slice(0, oi + 1), ...add, ...original.slice(oi + 1)];
  // The current song is never an autoplay one (`promoteAuto`), so these land before the autoplay songs.
  autoFrom += add.length;
  publishQueue();
  syncWindow();
}

function addToQueue(tracks: AppTrack[]) {
  if (!tracks.length) return;
  const add = tracks.map(toEntry);
  const wasEmpty = !entries.length;
  // After what the user chose, before the autoplay songs: queued songs play first.
  const autoCount = entries.length - autoFrom;
  entries = [...entries.slice(0, autoFrom), ...add, ...entries.slice(autoFrom)];
  original = [...original.slice(0, original.length - autoCount), ...add, ...original.slice(original.length - autoCount)];
  autoFrom += add.length;
  if (wasEmpty) {
    index = 0;
    natReady = false;
    resetTrackCounters();
    setProgress(0, entries[0].track.durationMs);
  }
  publishQueue();
  syncWindow();
}

function removeFromQueue(i: number) {
  const e = entries[i];
  if (!e) return;
  entries = entries.filter((_, j) => j !== i);
  original = original.filter((x) => x !== e);
  if (i < autoFrom) autoFrom--;
  if (!entries.length) return stopAll();
  if (i < index) {
    index--;
    publishQueue();
    syncWindow();
  } else if (i === index) {
    index = Math.min(i, entries.length - 1);
    publishQueue();
    if (natReady) load(index, isActive());
    else setProgress(0, entries[index].track.durationMs);
  } else {
    publishQueue();
    syncWindow();
  }
}

function moveInQueue(from: number, to: number) {
  // Moves stay among the songs the user chose (the Queue drags only "Up next"); autoplay songs keep their order.
  if (from === to || !entries[from] || to < 0 || to >= autoFrom || from >= autoFrom) return;
  const curUid = entries[index]?.uid;
  const list = entries.slice();
  const [moved] = list.splice(from, 1);
  list.splice(to, 0, moved);
  entries = list;
  // Unshuffled, `original` mirrors the visible order, so a later shuffle round-trip keeps the edit.
  if (!S().shuffle) original = list.slice();
  index = list.findIndex((e) => e.uid === curUid);
  publishQueue();
  syncWindow();
}

function jumpTo(i: number) {
  if (!entries[i]) return;
  errorStreak = 0;
  playerStore.setState({ error: null });
  if (i > autoFrom && i > index) {
    // A tap further down the autoplay songs: the ones it skips over are dropped, not left behind as played.
    const skipped = new Set(entries.slice(autoFrom, i));
    entries = entries.filter((e) => !skipped.has(e));
    original = original.filter((e) => !skipped.has(e));
    i = autoFrom;
    publishQueue();
  }
  load(i, true);
}

function setRepeat(mode: RepeatMode) {
  playerStore.setState({ repeat: mode });
  applyLoop();
  // Repeat keeps its meaning: no autoplay while it is on (and back when it is off again).
  if (mode !== 'off') dropAutoplay();
  else scheduleAutoplay();
  syncWindow();
  persistState();
}

const REPEAT_CYCLE: Record<RepeatMode, RepeatMode> = { off: 'all', all: 'one', one: 'off' };

function cycleRepeat() {
  setRepeat(REPEAT_CYCLE[S().repeat]);
}

function toggleShuffle() {
  const shuffle = !S().shuffle;
  const cur = entries[index];
  if (cur) {
    if (shuffle) {
      // Only what the user chose is shuffled; the autoplay songs stay last, in their order.
      entries = shuffleChosen(original, cur, entries.length - autoFrom, shuffled);
      index = 0;
    } else {
      entries = original.slice();
      index = Math.max(0, entries.indexOf(cur));
    }
  }
  publishQueue({ shuffle });
  syncWindow();
}

// --- Sleep timer -----------------------------------------------------------------------------
// The rules are pure in sleep.ts. On Android, JS timers don't fire with the screen off or when Android Auto runs the
// app headless, so the clock is the status events native sends while audio plays (`onStatus` calls `tickSleep`).
// The timeout below only helps in the foreground, where it ends a timer that runs out while paused.
// Pausing by hand keeps the timer; only firing, lapsing or turning it off ends it.

/** The player's volume: the sleep timer's fade times the song's normalisation gain. Neither ever replaces the other. */
const outputGain = () => sleepGain * normGain;

/** What native was last told (JSON), so an unchanged window isn't sent again. */
let sentItemGains = '';

/**
 * Tells native the gain of every song in its window (by URI) and the sleep fade, so on a gapless advance it applies the
 * new song's gain itself at once instead of waiting for JS to hear of the advance (see audio.ts `setItemGains`). The
 * current song's volume is still set by `pushGain` (the source of truth, and all there is on the web and on iOS).
 * Songs without tags are sent as 1 so the previous song's cut is undone.
 */
function pushItemGains(force = false) {
  if (!nat || Platform.OS !== 'android') return;
  const mode = settingsStore.getState().normalization;
  const gains: Record<string, number> = {};
  if (mode !== 'off') {
    for (let k = 0; k < natUids.length; k++) {
      const i = entries.findIndex((e) => e.uid === natUids[k]);
      if (i < 0) continue;
      gains[natUris[k]!.split('\n')[0]!] = gainForQueue(mode, (j) => entries[j]?.track, entries.length, i, gainsOf, preampDb());
    }
  }
  const key = JSON.stringify([gains, sleepGain]);
  if (!force && key === sentItemGains) return;
  sentItemGains = key;
  try {
    setItemGains(nat, gains, sleepGain);
  } catch {
    // Released natively, or an older native build without it: the JS volume is the fallback.
  }
}

/** What native was last told about the songs whose seeks it must hand to JS (JSON), so an unchanged window isn't sent again. */
let sentSeekRelay = '';

/**
 * Names the songs in the window that ExoPlayer can't seek (converted Navidrome / Jellyfin streams, `seekBlockedOnConverted`)
 * so a seek from the lock screen, notification, Android Auto or a media key on one comes back as `remoteSeek` and takes
 * the in-app path (`seekFromOutside`) instead of restarting the song. For those JS can reload at a place it also hands
 * over the song's length and where its stream starts, so the session shows the song's clock and a seek bar (`seekRelayItem`).
 * Android's session player (the patch) and, on the web, the browser's media session clock (audio.web.ts).
 */
function pushSeekRelay() {
  if (!nat || (Platform.OS !== 'android' && Platform.OS !== 'web')) return;
  const server = settingsStore.getState().serverKind ?? 'blednify';
  const byOffset = subsonicSeeksByOffset();
  const items: SeekRelayItem[] = [];
  for (let k = 0; k < natUids.length; k++) {
    const e = entries.find((x) => x.uid === natUids[k]);
    const item = e ? seekRelayItem(natUris[k]!.split('\n')[0]!, e.track, server, byOffset) : null;
    if (item) items.push(item);
  }
  const key = JSON.stringify(items);
  if (key === sentSeekRelay) return;
  sentSeekRelay = key;
  try {
    setSeekRelay(nat, items);
  } catch {
    // Released natively, or an older native build without it: ExoPlayer's own seek is the fallback.
  }
}

// --- Sound -----------------------------------------------------------------------------------
// Settings → Sound (core/sound.ts). Speed, pitch, silence skipping and the effects are properties of the player, so a
// new one is told at once; the crossfade is planned per pair of window slots, like the gains, so native can start a mix
// by itself while JS is throttled. Which pairs mix, and for how long, is `planCrossfade` (sound-pure.ts).

/** What native was last told (the settings key and the plan as JSON); a new player starts with the defaults. */
let sentSound = '';
let sentCrossfade = '';

function pushSound() {
  if (!nat) return;
  const sound = soundStore.getState();
  const s = roomDispatch
    // A room keeps in step by speed, so the direct USB output waits until it is left.
    ? { ...sound, bitPerfectUsb: false, speed: roomRate, skipSilence: false, keepPitch: true }
    : { ...sound, bitPerfectUsb: usbOnLocalOutput(hasUsbSound, sound.bitPerfectUsb, false, !!casting || castOutputChanging) };
  const key = soundKey(s);
  if (key === sentSound) return;
  sentSound = key;
  try {
    setSoundConfig(nat, soundConfig(s, Platform.OS));
  } catch (e) {
    // Released natively, or an older native build without it: the song plays unprocessed.
    console.warn('[player] sound settings failed', errorMessage(e));
  }
}

function pushCrossfade() {
  if (!nat || Platform.OS !== 'android') return;
  const { crossfadeSec, albumGapless, bitPerfectUsb } = soundStore.getState();
  const plan: { from: string; to: string; ms: number }[] = [];
  const server = settingsStore.getState().serverKind ?? 'blednify';
  const byUid = !roomDispatch && !casting && !castOutputChanging && crossfadeSec > 0 ? new Map(entries.map((e) => [e.uid, e.track])) : null;
  const usbFormats = byUid && hasUsbSound && bitPerfectUsb ? bitPerfectUsbFormats() : [];
  for (let k = 0; byUid && k + 1 < natUids.length; k++) {
    const cur = byUid.get(natUids[k]!);
    if (!cur) continue;
    const next = byUid.get(natUids[k + 1]!);
    if (!next) continue;
    const from = natUris[k]!.split('\n')[0]!;
    const to = natUris[k + 1]!.split('\n')[0]!;
    if (usbFormats.length && (mayUseUsb(usbFormats, cur, !!predictServed(cur, uriKbps(from), server)) ||
      mayUseUsb(usbFormats, next, !!predictServed(next, uriKbps(to), server)))) continue;
    const ms = planCrossfade(cur, next, {
      seconds: crossfadeSec,
      albumGapless,
      repeatOne: S().repeat === 'one',
      outSeekable: !seekBlockedOnConverted(from, cur, server),
    });
    if (ms) plan.push({ from, to, ms });
  }
  const key = JSON.stringify(plan);
  if (key === sentCrossfade) return;
  sentCrossfade = key;
  try {
    setCrossfadePlan(nat, plan);
  } catch (e) {
    console.warn('[player] crossfade plan failed', errorMessage(e));
  }
}

soundStore.subscribe((s) => {
  if (!s.bitPerfectUsb) publishUsbReport();
  pushCrossfade();
  pushSound();
});

usbReportStore.subscribe(() => {
  if (!hasUsbSound || !soundStore.getState().bitPerfectUsb) return;
  sentCrossfade = '';
  pushCrossfade();
});

// The server's type is learnt a moment after a login is saved: until then no song had a length or a seek bar.
flavorStore.subscribe((s, prev) => {
  pushSeekRelay();
  // What mobile data streams at by default depends on it (`defaultMobileQuality`): the songs still to come are planned again.
  if (s.byOffset !== prev.byOffset) syncWindow();
});

function pushGain() {
  if (casting) return;
  pushItemGains();
  const g = outputGain();
  if (g === appliedGain) return;
  appliedGain = g;
  if (Platform.OS === 'web') setFadeGain(g);
  else if (nat) {
    try {
      nat.volume = g;
    } catch {
      // Released natively; a new player gets the gain in `createNative`.
    }
  }
}

function applySleepGain(g: number) {
  if (g === sleepGain) return;
  sleepGain = g;
  if (casting) {
    casting.sleepVolume ??= castStore.getState().volume;
    void setCastVolume(casting.sleepVolume * g);
    if (g === 1) casting.sleepVolume = undefined;
  }
  pushGain();
}

// --- Volume normalisation --------------------------------------------------------------------
// ReplayGain: the current song's gain (core/normalize-pure.ts) is applied when it becomes current. The native volume is
// one value for the whole playlist, so a gapless advance changes it as the event reaches JS, a few milliseconds after
// native moved on. Songs stored before the server sent tags (likes, playlists) are looked up once.

const { gainsOf, fetchMissing: fetchMissingGains } = createGainLookup({
  ahead: () => entries.slice(Math.max(index, 0), index + 3).map((e) => e.track),
  offline: () => offlineOnly,
  onTags: () => refreshNorm(),
});

function refreshNorm() {
  normGain = gainForQueue(settingsStore.getState().normalization, (i) => entries[i]?.track, entries.length, index, gainsOf, preampDb());
  pushGain();
  fetchMissingGains();
}

settingsStore.subscribe((s, prev) => {
  if (s.normalization !== prev.normalization || s.loudness !== prev.loudness) refreshNorm();
});

function tickSleep() {
  const active = isActive();
  const wasActive = sleepWasActive;
  sleepWasActive = active;
  const t = sleepTimer();
  if (!t) return;
  const step = sleepStep(t, Date.now(), active, wasActive);
  if (step.kind === 'run') applySleepGain(step.gain);
  else if (step.kind === 'fire') {
    // Pause first, then restore the volume, so the restore can't be heard; both reach native in this order.
    if (roomDispatch) roomDispatch({ type: 'localPause' });
    else pause();
    clearSleep();
    applyLoop();
  } else {
    clearSleep();
    applyLoop();
  }
}

function scheduleSleepTimeout() {
  if (sleepTimeout) clearTimeout(sleepTimeout);
  sleepTimeout = null;
  const t = sleepTimer();
  if (t?.kind !== 'time') return;
  sleepTimeout = setTimeout(
    () => {
      sleepTimeout = null;
      tickSleep();
      scheduleSleepTimeout();
    },
    Math.max(250, t.deadline - Date.now() + 50),
  );
}

/** Ends the timer and restores the volume; the caller re-syncs the native window if it needs to. */
function clearSleep() {
  sleepStore.setState({ timer: null });
  if (sleepTimeout) clearTimeout(sleepTimeout);
  sleepTimeout = null;
  applySleepGain(1);
}

function setSleep(t: SleepTimer | null) {
  const before = sleepTimer();
  if (!t) clearSleep();
  else sleepStore.setState({ timer: t });
  sleepWasActive = isActive();
  // Arming or ending "end of song" changes whether native chains the next song (see `chainsNext`).
  if (chainsNext(before) !== chainsNext(t)) {
    applyLoop();
    syncWindow();
  }
  scheduleSleepTimeout();
  // Applies the gain at once: extending during the fade brings the volume back.
  if (t) tickSleep();
}

/** Every entry point reads the saved queue first, in case it is called before startCore restored it. */
const restoring =
  <A extends unknown[], R>(fn: (...args: A) => R) =>
  (...args: A): R => {
    restoreQueue();
    return fn(...args);
  };

let personal: {
  entries: Entry[]; original: Entry[]; index: number; autoFrom: number; radio: boolean;
  repeat: RepeatMode; shuffle: boolean; position: number;
} | undefined;

export const roomPlayback = {
  enter(dispatch: (action: RoomAction) => void) {
    if (roomDispatch || casting) return;
    if (nativeCast && kv.getString(CAST_RESUME)) forgetCastResume();
    restoreQueue();
    persistState();
    flushQueuePersist();
    savePersonalPosition(Math.round(livePositionMs()));
    personal = { entries, original, index, autoFrom, radio, repeat: S().repeat, shuffle: S().shuffle, position: livePositionMs() };
    roomDispatch = dispatch;
    if (nat) setRoomControls(nat, true);
    queueGen++;
    stopAll();
    entries = [];
    original = [];
    autoFrom = 0;
    index = -1;
    radio = false;
    publishQueue({ repeat: 'off', shuffle: false, error: null });
    pushSound();
    pushCrossfade();
  },
  leave() {
    if (!personal) return;
    stopAll();
    ({ entries, original, index, autoFrom, radio } = personal);
    const { position, repeat, shuffle } = personal;
    personal = undefined;
    roomDispatch = undefined;
    if (nat) setRoomControls(nat, false);
    roomRate = 1;
    publishQueue({ repeat, shuffle, error: null });
    if (index >= 0) load(index, false, position);
    else setProgress(0, 0);
    pushSound();
    pushCrossfade();
  },
  queue(tracks: AppTrack[], at: number, position: number, reload: boolean) {
    if (!roomDispatch) return;
    entries = tracks.map(toEntry);
    original = entries.slice();
    autoFrom = entries.length;
    // Keep the existing native slot when an edit only adds/reorders other songs.
    if (!reload && natUids.length && entries[at]) {
      entries[at].uid = natUids[natCur] ?? entries[at].uid;
    }
    index = at;
    publishQueue({ error: null });
    if (reload) {
      pause();
      if (at >= 0) load(at, false, position);
      else stopAll();
    }
  },
  play, pause, seek: seekTo,
  position: livePositionMs,
  active: isActive,
  loaded: () => curLoaded,
  seekable: () => !seekBlocked(),
  rate(rate: number) {
    if (roomRate === rate) return;
    roomRate = rate;
    pushSound();
  },
};

function roomAction(action: RoomAction): boolean {
  if (!roomDispatch) return false;
  roomDispatch(action);
  return true;
}

const sharedIds = (tracks: AppTrack[]) => tracks.map((track) => track.origin === 'remote' ? track.id : null);

export const player = {
  playTracks: restoring((tracks: AppTrack[], startIndex?: number, opts?: { shuffle?: boolean; radio?: boolean }) => {
    if (!roomAction({ type: 'replace', ids: sharedIds(tracks), index: startIndex })) playTracks(tracks, startIndex, opts);
  }),
  togglePlay: restoring(() => {
    if (roomAction({ type: 'toggle' })) return;
    if (isActive()) pause();
    else play();
  }),
  play: restoring(() => { if (!roomAction({ type: 'play' })) play(); }),
  pause: restoring(() => { if (!roomAction({ type: 'pause' })) pause(); }),
  next: restoring(() => { if (!roomAction({ type: 'next' })) next(); }),
  previous: restoring(() => { if (!roomAction({ type: 'previous' })) previous(); }),
  seekTo: restoring((ms: number) => roomAction({ type: 'seek', ms }) || seekTo(ms)),
  seekFromOutside: restoring((ms: number, inSong: boolean = false) => {
    if (!roomAction({ type: 'seek', ms })) seekFromOutside(ms, inSong);
  }),
  playNext: restoring((tracks: AppTrack[]) => { if (!roomAction({ type: 'insert', ids: sharedIds(tracks) })) playNext(tracks); }),
  addToQueue: restoring((tracks: AppTrack[]) => { if (!roomAction({ type: 'add', ids: sharedIds(tracks) })) addToQueue(tracks); }),
  removeFromQueue: restoring((index: number) => { if (!roomAction({ type: 'remove', index })) removeFromQueue(index); }),
  moveInQueue: restoring((from: number, to: number) => { if (!roomAction({ type: 'move', from, to })) moveInQueue(from, to); }),
  jumpTo: restoring((index: number) => { if (!roomAction({ type: 'jump', index })) jumpTo(index); }),
  setRepeat: restoring((mode: RepeatMode) => { if (!roomAction({ type: 'unsupported' })) setRepeat(mode); }),
  cycleRepeat: restoring(() => { if (!roomAction({ type: 'unsupported' })) cycleRepeat(); }),
  toggleShuffle: restoring(() => { if (!roomAction({ type: 'unsupported' })) toggleShuffle(); }),
  sleepIn: (minutes: number) => setSleep(armSleep(minutes, Date.now())),
  sleepAtEndOfSong: () => setSleep({ kind: 'endOfSong' }),
  extendSleep: (minutes: number) => {
    const t = sleepTimer();
    if (t) setSleep(extendSleep(t, minutes, Date.now()));
  },
  cancelSleep: () => setSleep(null),
};
