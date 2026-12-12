import { Platform } from 'react-native';
import { createMMKV } from 'react-native-mmkv';
import { create, useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';

import { isCleartextPublic, isLocalHost, normalizeServerUrl } from './hosts';
import { queryClient } from './query-client';
import { secrets } from './secrets';

export { isCleartextPublic, isLocalHost, normalizeServerUrl };

/** Single synchronous key-value store for settings and small persisted state. */
export const kv = createMMKV({ id: 'blednify' });

const K_SERVER = 'settings.serverUrl';
const K_WIFI = 'settings.downloadOnWifiOnly';
const K_DL_LIKED = 'settings.downloadLiked';
const K_TOKEN = 'settings.accessToken';
const K_ADMIN = 'settings.adminMode';
const K_ADMIN_TOKEN = 'settings.adminToken';
const K_LYRICS_ONLINE = 'settings.lyricsOnline';
const K_AUTOPLAY = 'settings.autoplay';
const K_REPORT_PLAYS = 'settings.reportPlays';
const K_KIND = 'settings.serverKind';
const K_SUBSONIC = 'settings.subsonic';

/** What the saved server speaks: Blednify's own API, or the Subsonic API (Navidrome, Gonic, Airsonic, ...). */
export type ServerKind = 'blednify' | 'subsonic';
/** Subsonic token auth: `t = md5(password + s)`. The password itself is never stored. */
export type SubsonicAuth = { user: string; t: string; s: string };

function readSubsonic(): SubsonicAuth | null {
  try {
    const raw = secrets.get(K_SUBSONIC);
    const v = raw ? (JSON.parse(raw) as Partial<SubsonicAuth>) : null;
    return v?.user && v.t && v.s ? { user: v.user, t: v.t, s: v.s } : null;
  } catch {
    return null;
  }
}

type SettingsValues = {
  serverUrl: string;
  accessToken: string;
  downloadOnWifiOnly: boolean;
  /** Keep every liked server song downloaded (core/auto-downloads.ts). */
  downloadLiked: boolean;
  /** Shows upload / delete / rescan tools for the configured server. */
  adminMode: boolean;
  /** The server's ADMIN_TOKEN; only sent with admin requests. */
  adminToken: string;
  /** Look up lyrics of imported tracks on lrclib.net (server tracks use the server's lookup). */
  lyricsOnline: boolean;
  /** When what the user played runs out, keep going with related songs (core/player/autoplay.ts). */
  autoplay: boolean;
  /** On a Subsonic server: send now-playing and plays (scrobbles) to it (core/subsonic-sync.ts). */
  reportPlays: boolean;
  serverKind: ServerKind;
  /** Set when `serverKind` is 'subsonic'. */
  subsonic: SubsonicAuth | null;
};

/** The web app is served by the Blednify server itself, so its own origin is the server. */
function defaultWebServer(): string {
  return Platform.OS === 'web' && typeof location !== 'undefined' && /^https?:$/.test(location.protocol) ? location.origin : '';
}

export const settingsStore = create<SettingsValues>(() => ({
  serverUrl: kv.getString(K_SERVER) ?? process.env.EXPO_PUBLIC_API_URL ?? defaultWebServer(),
  accessToken: secrets.get(K_TOKEN) ?? '',
  downloadOnWifiOnly: kv.getBoolean(K_WIFI) ?? true,
  downloadLiked: kv.getBoolean(K_DL_LIKED) ?? false,
  adminMode: kv.getBoolean(K_ADMIN) ?? false,
  adminToken: secrets.get(K_ADMIN_TOKEN) ?? '',
  lyricsOnline: kv.getBoolean(K_LYRICS_ONLINE) ?? true,
  autoplay: kv.getBoolean(K_AUTOPLAY) ?? true,
  reportPlays: kv.getBoolean(K_REPORT_PLAYS) ?? true,
  serverKind: kv.getString(K_KIND) === 'subsonic' && readSubsonic() ? 'subsonic' : 'blednify',
  subsonic: kv.getString(K_KIND) === 'subsonic' ? readSubsonic() : null,
}));

/** The Subsonic credentials when the saved server is a Subsonic one, else null (a Blednify server). */
export const getSubsonic = (): SubsonicAuth | null => {
  const s = settingsStore.getState();
  return s.serverKind === 'subsonic' ? s.subsonic : null;
};
export function useServerKind(): ServerKind {
  return useStore(settingsStore, (s) => s.serverKind);
}

export const getServerBase = (): string => normalizeServerUrl(settingsStore.getState().serverUrl);

export function useServerBase(): string {
  return normalizeServerUrl(useStore(settingsStore, (s) => s.serverUrl));
}

function setServerUrl(url: string) {
  const v = url.trim();
  kv.set(K_SERVER, v);
  settingsStore.setState({ serverUrl: v });
}

/** The public demo server (open reads, no token, Creative Commons music). */
export const DEMO_SERVER_URL = 'https://blednify-demo.vetos.site';

/** Saves the server address and access token together, then refetches everything against them. */
export function saveConnection(url: string, token: string, subsonic: SubsonicAuth | null = null): void {
  setServerUrl(url);
  secrets.set(K_TOKEN, subsonic ? '' : token.trim());
  kv.set(K_KIND, subsonic ? 'subsonic' : 'blednify');
  secrets.set(K_SUBSONIC, subsonic ? JSON.stringify(subsonic) : null);
  settingsStore.setState({ accessToken: subsonic ? '' : token.trim(), serverKind: subsonic ? 'subsonic' : 'blednify', subsonic });
  void queryClient.invalidateQueries();
}

function setDownloadLiked(v: boolean) {
  kv.set(K_DL_LIKED, v);
  settingsStore.setState({ downloadLiked: v });
}

function setDownloadOnWifiOnly(v: boolean) {
  kv.set(K_WIFI, v);
  settingsStore.setState({ downloadOnWifiOnly: v });
}

function setAdminMode(v: boolean) {
  kv.set(K_ADMIN, v);
  settingsStore.setState({ adminMode: v });
}

function setAdminToken(token: string) {
  secrets.set(K_ADMIN_TOKEN, token.trim());
  settingsStore.setState({ adminToken: token.trim() });
}

function setLyricsOnline(v: boolean) {
  kv.set(K_LYRICS_ONLINE, v);
  settingsStore.setState({ lyricsOnline: v });
}

function setReportPlays(v: boolean) {
  kv.set(K_REPORT_PLAYS, v);
  settingsStore.setState({ reportPlays: v });
}

function setAutoplay(v: boolean) {
  kv.set(K_AUTOPLAY, v);
  settingsStore.setState({ autoplay: v });
}

export function useSettings(): SettingsValues & {
  setServerUrl(url: string): void;
  setDownloadOnWifiOnly(v: boolean): void;
  setDownloadLiked(v: boolean): void;
  setAdminMode(v: boolean): void;
  setAdminToken(token: string): void;
  setLyricsOnline(v: boolean): void;
  setAutoplay(v: boolean): void;
  setReportPlays(v: boolean): void;
} {
  const values = useStore(settingsStore, useShallow((s) => s));
  // Admin tools (uploads, deletes, rescans, imports) are Blednify-server features.
  const adminMode = values.adminMode && values.serverKind === 'blednify';
  return { ...values, adminMode, setServerUrl, setDownloadOnWifiOnly, setDownloadLiked, setAdminMode, setAdminToken, setLyricsOnline, setAutoplay, setReportPlays };
}

// ---------------------------------------------------------------------------------------------
// Appearance

const K_THEME = 'settings.theme.v1';

/** A theme preset (see ui/theme.ts) plus optional custom colors layered on top of it. */
export type ThemePref = {
  preset: string;
  /** Custom accent `#RRGGBB`, else the preset's. */
  accent: string | null;
  /** Custom background `#RRGGBB` (surfaces and text are derived from it), else the preset's. */
  background: string | null;
};

const DEFAULT_THEME: ThemePref = { preset: 'blednify', accent: null, background: null };

function readTheme(): ThemePref {
  try {
    const raw = kv.getString(K_THEME);
    return raw ? { ...DEFAULT_THEME, ...(JSON.parse(raw) as Partial<ThemePref>) } : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

export const themeStore = create<ThemePref>(readTheme);

export function setThemePref(patch: Partial<ThemePref>): void {
  const next = { ...themeStore.getState(), ...patch };
  kv.set(K_THEME, JSON.stringify(next));
  themeStore.setState(next, true);
}

export function useThemePref(): ThemePref {
  return useStore(themeStore, (s) => s);
}

// ---------------------------------------------------------------------------------------------
// Navigation style

const K_NAV_STYLE = 'settings.navStyle.v1';

/**
 * How the phone layout draws its bottom navigation and mini player: `classic` docks a bar under the
 * content, `floating` and `glass` float pills over it (see ui/chrome).
 */
export type NavStyle = 'classic' | 'floating' | 'glass';

const NAV_STYLES: readonly NavStyle[] = ['classic', 'floating', 'glass'];

function readNavStyle(): NavStyle {
  const raw = kv.getString(K_NAV_STYLE);
  return NAV_STYLES.includes(raw as NavStyle) ? (raw as NavStyle) : 'classic';
}

export const navStyleStore = create<{ style: NavStyle }>(() => ({ style: readNavStyle() }));

export function setNavStyle(style: NavStyle): void {
  kv.set(K_NAV_STYLE, style);
  navStyleStore.setState({ style });
}

export function useNavStyle(): NavStyle {
  return useStore(navStyleStore, (s) => s.style);
}
