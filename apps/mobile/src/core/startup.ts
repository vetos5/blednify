import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { resumeDownloads } from './downloads';
import { startNetworkSources } from './sources/runtime';
import { readComposer } from './import/importer';
import { resumeImports } from './imports';
import { setJellyfinClientInfo } from './jellyfin';
import { loadLibIndex } from './lib-index';
import { backfillComposers, claimUnstampedRows } from './library';
import { startListenBrainz } from './listenbrainz-sync';
import { startNowPlaying } from './now-playing';
import { registerOfflineShell } from './offline-shell';
import { startLibrarySync } from './library-sync';
import { startLibraryWatch } from './library-watch';
import { startStats } from './stats';
import { startRemoteSync } from './remote-sync';
import { startAutoDownloads } from './auto-downloads';
import { configureAudio, refreshQueueTracks, restoreQueue } from './player/engine';
import { fileStorageSupported } from './platform';
import { startPruning } from './prune';
import { resetServerQueries } from './query-client';
import { settingsStore } from './settings';
import { startIdShapes } from './id-shapes';
import { armLevelControl } from './player/volume';
import { ensureSubsonicFlavor } from './subsonic-flavor';
import { errorMessage } from './util';
import { syncWebSession } from './web-session';

/** Background work starts this long after the library index is loaded (the first screen is up by then). */
const BACKGROUND_START_DELAY_MS = 1_500;

/**
 * Starts work nobody is waiting for (backups, pruning, scrobble and star sync, import resume): network and database
 * only, so it doesn't compete with the first frames. React Native has no "after interactions" hook any more, so this
 * is a plain delay; a headless start (Android Auto) runs it when JS timers do.
 */
const afterLaunch = (fn: () => void): void => void setTimeout(fn, BACKGROUND_START_DELAY_MS);

/** Gives the rows saved before servers were told apart the saved Subsonic login's stamp (library.ts `claimUnstampedRows`). */
const claimRows = (): void => void claimUnstampedRows().catch((e) => console.warn('[core] claiming saved rows failed', errorMessage(e)));

let ready: Promise<void> | null = null;
const readyListeners: (() => void)[] = [];

/**
 * One-time, non-blocking startup: DB + migrations, library index, audio session, pending downloads.
 * Runs from the UI (CoreProvider) or headless, when Android Auto wakes the app before any screen exists.
 * Resolves once the library index is loaded (tracks resolve to downloads / the server from then on).
 */
export function startCore(): Promise<void> {
  if (ready) return ready;
  // Runs from an effect, so after the first frame: only the current song was read before it (see engine.ts). The rest
  // of the saved queue is read once the library index is in (refreshQueueTracks below), so its songs are resolved
  // against the downloads once instead of twice; every player entry point reads it first if it is asked sooner.
  // What a Jellyfin server lists this install as (Dashboard → Devices).
  setJellyfinClientInfo({ device: Platform.OS === 'web' ? 'Web browser' : 'Android phone', version: Constants.expoConfig?.version ?? '0' });
  startIdShapes(resetServerQueries);
  armLevelControl();
  void configureAudio();
  void syncWebSession();
  registerOfflineShell();
  ready = loadLibIndex()
    .then(() => {
      refreshQueueTracks();
      claimRows();
      startStats();
      startAutoDownloads();
      afterLaunch(() => {
        if (fileStorageSupported) void backfillComposers(readComposer).catch((e) => console.warn('[core] composer scan failed', errorMessage(e)));
        startPruning();
        startNetworkSources();
        startLibraryWatch();
        startLibrarySync();
        startRemoteSync();
        startListenBrainz();
        startNowPlaying();
        void ensureSubsonicFlavor();
        void resumeImports().catch((e) => console.warn('[core] imports resume failed', errorMessage(e)));
      });
      if (fileStorageSupported) void resumeDownloads().catch((e) => console.warn('[core] downloads resume failed', errorMessage(e)));
    })
    .catch((e) => {
      console.warn('[core] library init failed', errorMessage(e));
      restoreQueue();
    })
    .finally(() => readyListeners.splice(0).forEach((fn) => fn()));
  settingsStore.subscribe((s, prev) => {
    if (s.serverUrl !== prev.serverUrl || s.accessToken !== prev.accessToken) {
      void syncWebSession();
      refreshQueueTracks();
    }
    // Another kind of server, or another login, at any address: lists and covers built for the old one are stale.
    if (s.serverKind !== prev.serverKind || s.subsonic !== prev.subsonic || s.jellyfin !== prev.jellyfin) resetServerQueries();
    if (s.subsonic && (s.subsonic !== prev.subsonic || s.serverUrl !== prev.serverUrl)) claimRows();
    if (s.subsonic && (s.subsonic !== prev.subsonic || s.serverUrl !== prev.serverUrl)) void ensureSubsonicFlavor();
  });
  return ready;
}

/** Run `fn` once startup has finished (immediately-ish if it already has). */
export function whenCoreReady(fn: () => void): void {
  if (ready) void ready.then(fn);
  else readyListeners.push(fn);
}
