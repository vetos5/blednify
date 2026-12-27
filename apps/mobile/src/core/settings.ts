import { AUTOPLAY_MODES, type AutoplayMode } from './player/autoplay';
import { getRandomBytes } from 'expo-crypto';
import { Platform } from 'react-native';
import { createMMKV } from 'react-native-mmkv';
import { create, useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';

import { isCleartextPublic, isLocalHost, normalizeServerUrl } from './hosts';
import { jellyfinLogout } from './jellyfin';
import { staleJellyfinLogin, type JellyfinAuth } from './jellyfin-pure';
import { nextLastLogins, parseLastLogins, type LastLogins } from './last-login';
import {
  DEFAULT_THEME_PREF,
  MAX_USER_THEMES,
  THEME_PREF_VERSION,
  cleanThemeName,
  newUserThemeId,
  parseThemePref,
  type ThemeDraft,
  type ThemePref,
  type UserTheme,
} from './theme-pref';
import { queryClient } from './query-client';
import { parseLoudness, parseNormMode, type Loudness, type NormMode } from './normalize-pure';
import { parseQuality, type StreamQuality } from './stream-quality-pure';
import { SECRET_KEYS, secrets } from './secrets';
import { parseRoute, type HomeRoute } from './server-route-pure';
import type { VerifiedHome } from './server-route';
import { isIosWeb } from '../ui/platform';

export { isCleartextPublic, isLocalHost, normalizeServerUrl };

/** Single synchronous key-value store for settings and small persisted state. */
export const kv = createMMKV({ id: 'blednify' });

const K_HOME = 'settings.homeRoute';
const K_SERVER = 'settings.serverUrl';
const K_WIFI = 'settings.downloadOnWifiOnly';
const K_DL_LIKED = 'settings.downloadLiked';
const K_TOKEN = SECRET_KEYS.accessToken;
const K_ADMIN = 'settings.adminMode';
const K_ADMIN_TOKEN = SECRET_KEYS.adminToken;
const K_AMLL = 'settings.lyricsAmll';
const K_LYRICS_ONLINE = 'settings.lyricsOnline';
const K_AUTOPLAY_MODE = 'settings.autoplayMode';
const K_AUTOPLAY = 'settings.autoplay';
const K_REPORT_PLAYS = 'settings.reportPlays';
const K_KIND = 'settings.serverKind';
const K_Q_WIFI = 'settings.streamQuality.wifi';
const K_Q_MOBILE = 'settings.streamQuality.mobile';
const K_Q_WEB = 'settings.streamQuality.web';
const K_Q_DOWNLOAD = 'settings.downloadQuality';
const K_NORM = 'settings.normalization';
const K_LOUDNESS = 'settings.loudness';
const K_SUBSONIC = SECRET_KEYS.subsonic;
const K_JELLYFIN = SECRET_KEYS.jellyfin;
const K_JELLYFIN_DEVICE = 'jellyfin.deviceId';
const K_LAST_LOGINS = 'server.lastLogins';

/** What the saved server speaks: Blednify's own API, the Subsonic API (Navidrome, Gonic, Airsonic, ...) or Jellyfin's. */
export type ServerKind = 'blednify' | 'subsonic' | 'jellyfin';
export type { JellyfinAuth };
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

function readJellyfin(): JellyfinAuth | null {
  try {
    const raw = secrets.get(K_JELLYFIN);
    const v = raw ? (JSON.parse(raw) as Partial<JellyfinAuth>) : null;
    return v?.user && v.token && v.userId && v.deviceId ? { user: v.user, token: v.token, userId: v.userId, deviceId: v.deviceId } : null;
  } catch {
    return null;
  }
}

/** The saved kind, or 'blednify' when its login is gone (a login server without credentials can't be used). */
function readKind(): ServerKind {
  const k = kv.getString(K_KIND);
  if (k === 'subsonic' && readSubsonic()) return 'subsonic';
  if (k === 'jellyfin' && readJellyfin()) return 'jellyfin';
  return 'blednify';
}

type SettingsValues = {
  serverUrl: string;
  homeRoute: HomeRoute | null;
  /** Signs the home challenge of `homeRoute` (Blednify over http), else ''. */
  homeKey: string;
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
  lyricsAmll: boolean;
  /** When what the user played runs out, keep going with related songs (core/player/autoplay.ts). */
  autoplay: boolean;
  autoplayMode: AutoplayMode;
  /** On a Subsonic or Jellyfin server: send now-playing and plays to it (core/subsonic-sync.ts, core/jellyfin-sync.ts). */
  reportPlays: boolean;
  /** Streaming quality on Wi-Fi / wired, on mobile data, and in the web app (one choice there); core/stream-quality.ts. */
  streamQualityWifi: StreamQuality;
  /** null = never chosen: the default depends on the server kind (`defaultMobileQuality`). */
  streamQualityMobile: StreamQuality | null;
  streamQualityWeb: StreamQuality;
  /** What new downloads are made at. */
  downloadQuality: StreamQuality;
  /** Volume normalisation (ReplayGain): core/normalize-pure.ts. */
  normalization: NormMode;
  /** A pre-amp for normalised songs (capped, never clips): core/normalize-pure.ts. */
  loudness: Loudness;
  serverKind: ServerKind;
  /** Set when `serverKind` is 'subsonic'. */
  subsonic: SubsonicAuth | null;
  /** Set when `serverKind` is 'jellyfin'. */
  jellyfin: JellyfinAuth | null;
};

/** The web app is served by the Blednify server itself, so its own origin is the server. */
function defaultWebServer(): string {
  return Platform.OS === 'web' && typeof location !== 'undefined' && /^https?:$/.test(location.protocol) ? location.origin : '';
}

export const settingsStore = create<SettingsValues>(() => ({
  serverUrl: kv.getString(K_SERVER) ?? process.env.EXPO_PUBLIC_API_URL ?? defaultWebServer(),
  homeRoute: Platform.OS === 'web' ? null : parseRoute(kv.getString(K_HOME)),
  homeKey: secrets.get(SECRET_KEYS.homeKey) ?? '',
  accessToken: secrets.get(K_TOKEN) ?? '',
  downloadOnWifiOnly: kv.getBoolean(K_WIFI) ?? true,
  downloadLiked: kv.getBoolean(K_DL_LIKED) ?? false,
  adminMode: kv.getBoolean(K_ADMIN) ?? false,
  adminToken: secrets.get(K_ADMIN_TOKEN) ?? '',
  lyricsAmll: kv.getBoolean(K_AMLL) ?? false,
  lyricsOnline: kv.getBoolean(K_LYRICS_ONLINE) ?? true,
  autoplayMode: AUTOPLAY_MODES.find((mode) => mode === kv.getString(K_AUTOPLAY_MODE)) ?? "Balanced",
  autoplay: kv.getBoolean(K_AUTOPLAY) ?? true,
  reportPlays: kv.getBoolean(K_REPORT_PLAYS) ?? true,
  streamQualityWifi: parseQuality(kv.getString(K_Q_WIFI), 'original'),
  streamQualityMobile: kv.getString(K_Q_MOBILE) ? parseQuality(kv.getString(K_Q_MOBILE), 'normal') : null,
  streamQualityWeb: parseQuality(kv.getString(K_Q_WEB), 'original'),
  downloadQuality: parseQuality(kv.getString(K_Q_DOWNLOAD), 'original'),
  normalization: parseNormMode(kv.getString(K_NORM), 'auto'),
  loudness: parseLoudness(kv.getString(K_LOUDNESS), 'standard'),
  serverKind: readKind(),
  subsonic: readKind() === 'subsonic' ? readSubsonic() : null,
  jellyfin: readKind() === 'jellyfin' ? readJellyfin() : null,
}));

/** The Subsonic credentials when the saved server is a Subsonic one, else null (a Blednify server). */
export const getSubsonic = (): SubsonicAuth | null => {
  const s = settingsStore.getState();
  return s.serverKind === 'subsonic' ? s.subsonic : null;
};
/** The Jellyfin login when the saved server is a Jellyfin one, else null. */
export const getJellyfin = (): JellyfinAuth | null => {
  const s = settingsStore.getState();
  return s.serverKind === 'jellyfin' ? s.jellyfin : null;
};
/** The saved server is a Blednify server (not Navidrome/Subsonic, not Jellyfin): its own API, tokens and admin tools. */
export const isBlednifyServer = (): boolean => settingsStore.getState().serverKind === 'blednify';
/** The signed-in user on a Subsonic or Jellyfin server; '' on a Blednify server (which has no accounts). */
export const remoteUserOf = (s: Pick<SettingsValues, 'serverKind' | 'subsonic' | 'jellyfin'>): string =>
  s.serverKind === 'subsonic' ? (s.subsonic?.user ?? '') : s.serverKind === 'jellyfin' ? (s.jellyfin?.user ?? '') : '';

/** An id for this install, made once; Jellyfin lists it as the device (so signing in again doesn't add another). */
export function getJellyfinDeviceId(): string {
  let id = kv.getString(K_JELLYFIN_DEVICE);
  if (!id) {
    id = Array.from(getRandomBytes(12), (b) => b.toString(16).padStart(2, '0')).join('');
    kv.set(K_JELLYFIN_DEVICE, id);
  }
  return id;
}
export function useServerKind(): ServerKind {
  return useStore(settingsStore, (s) => s.serverKind);
}

export const getServerBase = (): string => normalizeServerUrl(settingsStore.getState().serverUrl);

export function useServerBase(): string {
  return normalizeServerUrl(useStore(settingsStore, (s) => s.serverUrl));
}

/** The address and username of the Navidrome / Jellyfin login that was saved before the server type changed (see last-login.ts). */
export const readLastLogins = (): LastLogins => parseLastLogins(kv.getString(K_LAST_LOGINS));

/** The public demo server (open reads, no token, Creative Commons music). */
export const DEMO_SERVER_URL = 'https://blednify-demo.vetos.site';

/** Saves the server address and access token together, then refetches everything against them. */
export function saveConnection(url: string, token: string, subsonic: SubsonicAuth | null = null, jellyfin: JellyfinAuth | null = null, verified?: VerifiedHome | null): void {
  const login = !!subsonic || !!jellyfin;
  const kind: ServerKind = subsonic ? 'subsonic' : jellyfin ? 'jellyfin' : 'blednify';
  // The sign-in being replaced or dropped is ended on its server (best effort, never waited for).
  const stale = staleJellyfinLogin(getJellyfin(), jellyfin);
  if (stale) void jellyfinLogout(getServerBase(), stale);
  // The login being left keeps its address and username (never its secrets) for the form's tab of that type.
  const before = settingsStore.getState();
  kv.set(K_LAST_LOGINS, JSON.stringify(nextLastLogins(readLastLogins(), { kind: before.serverKind, url: before.serverUrl, user: remoteUserOf(before) }, { kind, url })));
  const serverUrl = url.trim();
  // Left out: the address at home stays with the same server.
  const same = before.serverUrl === serverUrl && before.serverKind === kind;
  const home = Platform.OS === 'web' ? null : verified === undefined ? (same ? before.homeRoute : null) : (verified?.route ?? null);
  kv.set(K_SERVER, serverUrl);
  if (home) kv.set(K_HOME, JSON.stringify(home));
  else kv.remove(K_HOME);
  const homeKey = home ? (verified?.key ?? before.homeKey) : '';
  secrets.set(SECRET_KEYS.homeKey, homeKey || null);
  secrets.set(K_TOKEN, login ? '' : token.trim());
  kv.set(K_KIND, kind);
  secrets.set(K_SUBSONIC, subsonic ? JSON.stringify(subsonic) : null);
  secrets.set(K_JELLYFIN, jellyfin ? JSON.stringify(jellyfin) : null);
  settingsStore.setState({ serverUrl, homeRoute: home, homeKey, accessToken: login ? '' : token.trim(), serverKind: kind, subsonic, jellyfin });
  if (before.serverUrl !== serverUrl || before.serverKind !== kind || before.subsonic !== subsonic ||
      before.jellyfin !== jellyfin || before.accessToken !== (login ? '' : token.trim())) void queryClient.invalidateQueries();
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

function setLyricsAmll(v: boolean) {
  kv.set(K_AMLL, v);
  settingsStore.setState({ lyricsAmll: v });
}

function setLyricsOnline(v: boolean) {
  if (!v) setLyricsAmll(false);
  kv.set(K_LYRICS_ONLINE, v);
  settingsStore.setState({ lyricsOnline: v });
}

function setReportPlays(v: boolean) {
  kv.set(K_REPORT_PLAYS, v);
  settingsStore.setState({ reportPlays: v });
}

export function setAutoplayMode(mode: AutoplayMode) {
  kv.set(K_AUTOPLAY_MODE, mode);
  settingsStore.setState({ autoplayMode: mode });
}

function setAutoplay(v: boolean) {
  kv.set(K_AUTOPLAY, v);
  settingsStore.setState({ autoplay: v });
}

const QUALITY_KEYS = {
  streamQualityWifi: K_Q_WIFI,
  streamQualityMobile: K_Q_MOBILE,
  streamQualityWeb: K_Q_WEB,
  downloadQuality: K_Q_DOWNLOAD,
} as const;

function setQuality(field: keyof typeof QUALITY_KEYS, v: StreamQuality) {
  kv.set(QUALITY_KEYS[field], v);
  settingsStore.setState({ [field]: v });
}

function setNormalization(v: NormMode) {
  kv.set(K_NORM, v);
  settingsStore.setState({ normalization: v });
}

function setLoudness(v: Loudness) {
  kv.set(K_LOUDNESS, v);
  settingsStore.setState({ loudness: v });
}

export function useSettings(): SettingsValues & {
  setDownloadOnWifiOnly(v: boolean): void;
  setDownloadLiked(v: boolean): void;
  setAdminMode(v: boolean): void;
  setAdminToken(token: string): void;
  setLyricsOnline(v: boolean): void;
  setLyricsAmll(v: boolean): void;
  setAutoplay(v: boolean): void;
  setReportPlays(v: boolean): void;
  setQuality(field: keyof typeof QUALITY_KEYS, v: StreamQuality): void;
  setNormalization(v: NormMode): void;
  setLoudness(v: Loudness): void;
} {
  const values = useStore(settingsStore, useShallow((s) => s));
  // Admin tools (uploads, deletes, rescans, imports) are Blednify-server features.
  const adminMode = values.adminMode && values.serverKind === 'blednify';
  return { ...values, adminMode, setDownloadOnWifiOnly, setDownloadLiked, setAdminMode, setAdminToken, setLyricsOnline, setLyricsAmll, setAutoplay, setReportPlays, setQuality, setNormalization, setLoudness };
}

// ---------------------------------------------------------------------------------------------
// Appearance

const K_THEME = 'settings.theme.v1';

export type { Backdrop, ThemePref, UserTheme } from './theme-pref';

// The key keeps its `.v1` name (old installs read it); the JSON inside is versioned by `ThemePref.v`.
export const themeStore = create<ThemePref>(() => parseThemePref(kv.getString(K_THEME)));

export function setThemePref(patch: Partial<ThemePref>): void {
  const next = { ...themeStore.getState(), ...patch, v: THEME_PREF_VERSION };
  kv.set(K_THEME, JSON.stringify(next));
  themeStore.setState(next, true);
}

/** Saves a new user theme, selects it (dropping loose color tweaks: they are now the theme), and returns it; null when full. */
export function addUserTheme(draft: ThemeDraft): UserTheme | null {
  const { custom = [] } = themeStore.getState();
  const name = cleanThemeName(draft.name);
  if (!name || custom.length >= MAX_USER_THEMES) return null;
  const theme: UserTheme = { id: newUserThemeId(custom), name, bg: draft.bg, accent: draft.accent, backdrop: draft.backdrop };
  setThemePref({ custom: [...custom, theme], preset: theme.id, accent: null, background: null, backdrop: null });
  return theme;
}

/** Changes a saved theme. Editing the active one also drops the tweaks layered on it (they just became the theme). */
export function updateUserTheme(id: string, patch: Partial<ThemeDraft>): void {
  const { custom = [], preset } = themeStore.getState();
  const name = patch.name === undefined ? undefined : cleanThemeName(patch.name);
  if (patch.name !== undefined && !name) return;
  const next = custom.map((t) => (t.id === id ? { ...t, ...patch, name: name ?? t.name } : t));
  setThemePref(preset === id && (patch.bg || patch.accent || patch.backdrop) ? { custom: next, accent: null, background: null, backdrop: null } : { custom: next });
}

/** Deletes a saved theme; if it was the active one the app goes back to the default look. */
export function deleteUserTheme(id: string): void {
  const { custom = [], preset } = themeStore.getState();
  const next = custom.filter((t) => t.id !== id);
  setThemePref(preset === id ? { custom: next, preset: DEFAULT_THEME_PREF.preset, accent: null, background: null, backdrop: null } : { custom: next });
}

export function useThemePref(): ThemePref {
  return useStore(themeStore, (s) => s);
}

// ---------------------------------------------------------------------------------------------
// Navigation style

const K_NAV_STYLE = 'settings.navStyle.v1';

/**
 * How the phone layout draws its bottom navigation and mini player: `classic` docks a bar under the
 * content, `floating` and `expressive` float pills over it (see ui/chrome), `deck` docks a hardware player. On iPhone and
 * iPad (web) `expressive` is Apple's Liquid Glass, and the default there.
 */
export type NavStyle = 'classic' | 'floating' | 'expressive' | 'deck';

const NAV_STYLES: readonly NavStyle[] = ['classic', 'floating', 'expressive', 'deck'];

function readNavStyle(): NavStyle {
  const raw = kv.getString(K_NAV_STYLE);
  // Glass was a style of its own up to v0.2.2; Expressive is what took its place.
  if (raw === 'glass') return 'expressive';
  return NAV_STYLES.includes(raw as NavStyle) ? (raw as NavStyle) : isIosWeb ? 'expressive' : 'classic';
}

export const navStyleStore = create<{ style: NavStyle }>(() => ({ style: readNavStyle() }));

export function setNavStyle(style: NavStyle): void {
  kv.set(K_NAV_STYLE, style);
  navStyleStore.setState({ style });
}

export function useNavStyle(): NavStyle {
  return useStore(navStyleStore, (s) => s.style);
}

// ---------------------------------------------------------------------------------------------
// Fewer effects

const K_LITE = 'settings.lite.v1';

/**
 * Fewer effects, for slow phones: no blur, soft shadows, backdrops or endless animations. Android only. Off until turned
 * on, except on a TV (their boxes are slow) and in a bundle built with `EXPO_PUBLIC_LITE_DEFAULT=1` (a test build).
 */
export const liteStore = create<{ on: boolean }>(() => ({
  on: Platform.OS === 'android' && (kv.getBoolean(K_LITE) ?? (Platform.isTV || process.env.EXPO_PUBLIC_LITE_DEFAULT === '1')),
}));

export function setLite(on: boolean): void {
  kv.set(K_LITE, on);
  liteStore.setState({ on });
}

export function useLite(): boolean {
  return useStore(liteStore, (s) => s.on);
}

// ---------------------------------------------------------------------------------------------
// Vibration

const K_VIBRATION = 'settings.vibration.v1';

/** Every vibration the app makes (ui/haptics.ts). On until turned off. */
export const vibrationStore = create<{ on: boolean }>(() => ({ on: kv.getBoolean(K_VIBRATION) ?? true }));

export function setVibration(on: boolean): void {
  kv.set(K_VIBRATION, on);
  vibrationStore.setState({ on });
}

export function useVibration(): boolean {
  return useStore(vibrationStore, (s) => s.on);
}

/** Tiny Bled on the mini player, with any theme. Until chosen, on for those who picked the Bled theme. */
const K_MASCOT = 'settings.mascot.v1';

function readMascot(): boolean {
  const raw = kv.getString(K_MASCOT);
  return raw ? raw === '1' : themeStore.getState().preset === 'bled';
}

export const mascotStore = create<{ on: boolean }>(() => ({ on: readMascot() }));

export function setMascot(on: boolean): void {
  kv.set(K_MASCOT, on ? '1' : '0');
  mascotStore.setState({ on });
}

export function useMascot(): boolean {
  return useStore(mascotStore, (s) => s.on);
}
