import { router } from 'expo-router';
import { create, useStore } from 'zustand';

import type { Origin } from '@/core';

import { setPanel } from './desktop/store';
import { isWideNow } from './layout';
import type { SettingsPage } from './settings/pages';

/** Back, or Home for a page opened straight from a link or after a reload (nothing to go back to). */
export function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

export const nav = {
  album: (id: string, origin: Origin) => router.push({ pathname: '/album/[id]', params: { id, origin } }),
  artist: (id: string, origin: Origin) => router.push({ pathname: '/artist/[id]', params: { id, origin } }),
  playlist: (id: string) => router.push({ pathname: '/playlist/[id]', params: { id } }),
  mix: (id: string) => router.push({ pathname: '/mix/[id]', params: { id } }),
  /** A playlist kept on the Navidrome or Jellyfin server (read-only). */
  serverPlaylist: (id: string) => router.push({ pathname: '/server-playlist/[id]', params: { id } }),
  player: () => router.push('/player'),
  /** Wide layout: opens the side panel next to the page instead of a full-screen route. */
  queue: () => (isWideNow() ? setPanel('queue') : router.push('/queue')),
  lyrics: () => (isWideNow() ? setPanel('lyrics') : router.push('/lyrics')),
  upload: () => router.push('/upload'),
  importPlaylist: () => router.push('/import'),
  duplicates: () => router.push('/duplicates'),
  settings: () => router.push('/settings'),
  /** One page of Settings (see ui/settings/pages.ts). */
  settingsPage: (page: SettingsPage) => router.push({ pathname: '/settings/[page]', params: { page } }),
  /** The Server page with the Navidrome / Subsonic sign-in form instead of the Blednify one. */
  settingsSubsonic: () => router.push({ pathname: '/settings/[page]', params: { page: 'server', kind: 'subsonic' } }),
  /** The Server page with the Jellyfin sign-in form. */
  settingsJellyfin: () => router.push({ pathname: '/settings/[page]', params: { page: 'server', kind: 'jellyfin' } }),
  appearance: () => router.push('/appearance'),
  appIcon: () => router.push('/app-icon'),
  downloads: () => router.push('/downloads'),
  stats: () => router.push('/stats'),
  /** Story-style recap of `from`..`to` (YYYY-MM-DD, inclusive). */
  wrapped: (from: string, to: string, title?: string) =>
    router.push({ pathname: '/wrapped', params: { from, to, ...(title ? { title } : {}) } }),
  /** Switch tab; from a root-stack screen, pops back to the existing tabs (see `library`). */
  tab: (name: 'index' | 'search') => toTabs(name === 'index' ? '/' : '/search'),
  /** From a root-stack screen, pop back to the existing tabs instead of stacking a second tab navigator. */
  library: (filter?: LibraryFilter) => toTabs({ pathname: '/library', params: filter ? { filter } : {} }),
};

/** Name (and key) of the focused root-stack screen, kept by the root layout's `screenListeners`. */
const rootTopStore = create<{ name: string; key: string | null }>(() => ({ name: '(tabs)', key: null }));
export function trackRootFocus(name: string, key: string) {
  const now = rootTopStore.getState();
  if (now.name !== name || now.key !== key) rootTopStore.setState({ name, key });
}
/** Whether this very screen (not just one of its name) is the focused one. */
export function useIsRootTop(name: string, key: string): boolean {
  return useStore(rootTopStore, (s) => (s.key === null ? s.name === name : s.key === key));
}
/** Focused root-stack screen, as a hook. */
export function useRootTop(): string {
  return useStore(rootTopStore, (s) => s.name);
}

function toTabs(href: Parameters<typeof router.navigate>[0]) {
  // dismissTo only pops: with the tabs already on top (a page opened by URL, then a tab, so the tabs sit
  // above it) it is a no-op and the tab never changes. Switch in place then.
  if (rootTopStore.getState().name !== '(tabs)' && router.canDismiss()) router.dismissTo(href);
  else router.navigate(href);
}

export type LibraryFilter = 'playlists' | 'recents' | 'albums' | 'artists' | 'songs' | 'liked' | 'downloaded' | 'device';

export function parseOrigin(v: string | string[] | undefined): Origin {
  return v === 'local' ? 'local' : 'remote';
}
