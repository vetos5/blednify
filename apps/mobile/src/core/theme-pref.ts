import { msg, t } from '@/i18n';

// Pure theme-preference model: types, storage parsing (with migration) and the share code. No React, no storage.

export type Backdrop = 'none' | 'stars' | 'night' | 'glow' | 'metal';
export const BACKDROPS: readonly Backdrop[] = ['none', 'stars', 'night', 'glow', 'metal'];
export const isBackdrop = (v: unknown): v is Backdrop => typeof v === 'string' && (BACKDROPS as readonly string[]).includes(v);

/** A theme the user saved: just like a preset, a background + accent (everything else is derived) and a backdrop. */
export type UserTheme = {
  /** `user:<token>`; never reused, so a stored `preset` keeps pointing at the same theme. */
  id: string;
  name: string;
  /** `#RRGGBB`. */
  bg: string;
  accent: string;
  backdrop: Backdrop;
};

/** A theme preset (see ui/theme.ts) plus optional custom colors layered on top of it. */
export type ThemePref = {
  /** A preset id from ui/theme, or the id of one of `custom` (`user:...`). */
  preset: string;
  /** Custom accent `#RRGGBB`, else the preset's. */
  accent: string | null;
  /** Custom background `#RRGGBB` (surfaces and text are derived from it), else the preset's. */
  background: string | null;
  /** Custom backdrop, else the preset's. Absent on installs from before 2026-12-12 (= the preset's). */
  backdrop?: Backdrop | null;
  /** The user's saved themes. Absent on installs from before 2026-12-12 (= none). */
  custom?: readonly UserTheme[];
  /** The look of the phone player (and, for Poster and Flat, the album page). Absent = classic. */
  playerStyle?: PlayerStyle;
  /** Colors from the cover art. Absent = what the player style does on its own (see `coverColorsFor`). */
  coverColors?: CoverColorsMode;
  /** Classic only: the sung line and the file's format on the player (the other styles always show them). */
  lyricLine?: boolean;
  /** Storage layout version; see `parseThemePref`. */
  v?: number;
};

export type PlayerStyle = 'classic' | 'poster' | 'flat' | 'vinyl' | 'cassette';
export const PLAYER_STYLES: readonly PlayerStyle[] = ['classic', 'poster', 'flat', 'vinyl', 'cassette'];
export const PLAYER_STYLE_NAMES: Record<PlayerStyle, string> = { classic: msg('Classic'), poster: msg('Poster'), flat: msg('Flat'), vinyl: msg('Vinyl'), cassette: msg('Cassette') };
export const isPlayerStyle = (v: unknown): v is PlayerStyle => typeof v === 'string' && (PLAYER_STYLES as readonly string[]).includes(v);

export type CoverColorsMode = 'off' | 'player' | 'all';
export const isCoverColorsMode = (v: unknown): v is CoverColorsMode => v === 'off' || v === 'player' || v === 'all';

/** Where the cover's colors go: the pick, else Poster and Flat color both screens, Vinyl and Cassette the player, Classic none. */
export function coverColorsFor(pref: Pick<ThemePref, 'playerStyle' | 'coverColors'>): CoverColorsMode {
  if (pref.coverColors) return pref.coverColors;
  const style = pref.playerStyle ?? 'classic';
  return style === 'classic' ? 'off' : style === 'poster' || style === 'flat' ? 'all' : 'player';
}

export const THEME_PREF_VERSION = 2;
export const USER_THEME_PREFIX = 'user:';
export const MAX_USER_THEMES = 24;
export const MAX_THEME_NAME = 32;

export const DEFAULT_THEME_PREF: ThemePref = { preset: 'blednify', accent: null, background: null, backdrop: null, custom: [], v: THEME_PREF_VERSION };

/**
 * Presets dropped after v0.2.2 (each was a background, an accent and a backdrop, nothing hand-tuned). Whoever had one on
 * keeps the look: it becomes one of their saved themes.
 */
const RETIRED: Record<string, Omit<UserTheme, 'id'>> = {
  starry: { name: 'Starry night', bg: '#060A1A', accent: '#F5C451', backdrop: 'stars' },
  aurora: { name: 'Aurora', bg: '#05110E', accent: '#2EE6A6', backdrop: 'glow' },
  amethyst: { name: 'Amethyst', bg: '#0D0A16', accent: '#A78BFA', backdrop: 'glow' },
  ember: { name: 'Ember', bg: '#120A06', accent: '#FB923C', backdrop: 'none' },
};

/** `#RRGGBB` (upper case) for a 3 or 6 digit hex with an optional `#`, else null. */
export function hexOrNull(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(v.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
  return `#${h.toUpperCase()}`;
}

/** A theme name as stored and shown: control characters dropped, whitespace collapsed, capped. Null when nothing is left. */
export function cleanThemeName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const name = v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_THEME_NAME).trim();
  return name || null;
}

function cleanUserTheme(v: unknown): UserTheme | null {
  if (!v || typeof v !== 'object') return null;
  const t = v as Record<string, unknown>;
  const id = typeof t.id === 'string' && t.id.startsWith(USER_THEME_PREFIX) && t.id.length > USER_THEME_PREFIX.length && t.id.length <= 40 ? t.id : null;
  const name = cleanThemeName(t.name);
  const bg = hexOrNull(t.bg);
  const accent = hexOrNull(t.accent);
  if (!id || !name || !bg || !accent) return null;
  return { id, name, bg, accent, backdrop: isBackdrop(t.backdrop) ? t.backdrop : 'none' };
}

/**
 * What storage held, as a safe ThemePref. Layout v1 (before 2026-12-12) was `{ preset, accent, background }`; v2 adds
 * `backdrop`, `custom` and `v`. Unknown or damaged fields fall back to their defaults one by one, so a bad field never
 * costs the user the rest of their theme (and a broken blob never crashes the app at launch).
 */
export function parseThemePref(raw: string | null | undefined): ThemePref {
  if (!raw) return DEFAULT_THEME_PREF;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return DEFAULT_THEME_PREF;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return DEFAULT_THEME_PREF;
  const d = data as Record<string, unknown>;
  const seen = new Set<string>();
  const custom: UserTheme[] = [];
  if (Array.isArray(d.custom)) {
    for (const item of d.custom) {
      const t = cleanUserTheme(item);
      if (t && !seen.has(t.id) && custom.length < MAX_USER_THEMES) {
        seen.add(t.id);
        custom.push(t);
      }
    }
  }
  let preset = typeof d.preset === 'string' && d.preset ? d.preset : DEFAULT_THEME_PREF.preset;
  // A deleted or damaged user theme can't be shown; start from the default look rather than half of one.
  if (preset.startsWith(USER_THEME_PREFIX) && !seen.has(preset)) preset = DEFAULT_THEME_PREF.preset;
  let accent = hexOrNull(d.accent);
  let background = hexOrNull(d.background);
  let backdrop = isBackdrop(d.backdrop) ? d.backdrop : null;
  const retired = Object.hasOwn(RETIRED, preset) ? RETIRED[preset] : null;
  if (retired) {
    const id = `${USER_THEME_PREFIX}${preset}`;
    if (seen.has(id) || custom.length < MAX_USER_THEMES) {
      if (!seen.has(id)) custom.push({ id, ...retired });
      preset = id;
    } else {
      // No room for one more saved theme: the same look as custom colors on the default theme.
      preset = DEFAULT_THEME_PREF.preset;
      accent ??= retired.accent;
      background ??= retired.bg;
      backdrop ??= retired.backdrop;
    }
  }
  return {
    preset,
    accent,
    background,
    backdrop,
    custom,
    ...(isPlayerStyle(d.playerStyle) && d.playerStyle !== 'classic' ? { playerStyle: d.playerStyle } : null),
    ...(isCoverColorsMode(d.coverColors) ? { coverColors: d.coverColors } : null),
    ...(d.lyricLine === true ? { lyricLine: true } : null),
    v: THEME_PREF_VERSION,
  };
}

/** A fresh theme id. `rand` is injectable for tests. */
export function newUserThemeId(taken: readonly UserTheme[], rand: () => number = Math.random): string {
  for (;;) {
    const id = `${USER_THEME_PREFIX}${Math.floor(rand() * 36 ** 6).toString(36).padStart(6, '0')}`;
    if (!taken.some((t) => t.id === id)) return id;
  }
}

/** The default name for the next saved theme: "My theme", "My theme 2", ... */
export function nextThemeName(custom: readonly UserTheme[]): string {
  const names = new Set(custom.map((t) => t.name.toLowerCase()));
  const base = t('My theme');
  if (!names.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) if (!names.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
}

// --- Share code ----------------------------------------------------------------------------------

const CODE_PREFIX = 'blednify-theme';
const CODE_VERSION = 'v1';

export type ThemeDraft = Pick<UserTheme, 'name' | 'bg' | 'accent' | 'backdrop'>;

/** `blednify-theme:v1:<name>:<bg>:<accent>:<backdrop>`; the name is percent-encoded (so it holds no `:`), colors have no `#`. */
export function encodeThemeCode(t: ThemeDraft): string {
  const hex = (h: string) => (hexOrNull(h) ?? '#000000').slice(1);
  return [CODE_PREFIX, CODE_VERSION, encodeURIComponent(cleanThemeName(t.name) ?? 'Theme'), hex(t.bg), hex(t.accent), t.backdrop].join(':');
}

export type ThemeCodeResult = { ok: true; theme: ThemeDraft } | { ok: false; error: string };

/** Strict inverse of `encodeThemeCode`: anything that is not exactly a v1 code is refused with a reason. */
export function decodeThemeCode(input: string): ThemeCodeResult {
  const text = input.trim();
  if (!text) return { ok: false, error: t('Paste a theme code.') };
  if (text.length > 400) return { ok: false, error: t('That is too long to be a theme code.') };
  const parts = text.split(':');
  if (parts[0] !== CODE_PREFIX) return { ok: false, error: t('This is not a Blednify theme code.') };
  if (parts[1] !== CODE_VERSION) return { ok: false, error: t('This code is from a different version of the app.') };
  if (parts.length !== 6) return { ok: false, error: t('The theme code is incomplete.') };
  const [, , encName, bg, accent, backdrop] = parts;
  let decoded: string;
  try {
    decoded = decodeURIComponent(encName);
  } catch {
    return { ok: false, error: t('The theme name is damaged.') };
  }
  const name = cleanThemeName(decoded);
  if (!name) return { ok: false, error: t('The theme has no name.') };
  if (!/^[0-9a-f]{6}$/i.test(bg) || !/^[0-9a-f]{6}$/i.test(accent)) return { ok: false, error: t('The theme colors are not valid.') };
  if (!isBackdrop(backdrop)) return { ok: false, error: t('The theme backdrop is not valid.') };
  return { ok: true, theme: { name, bg: `#${bg.toUpperCase()}`, accent: `#${accent.toUpperCase()}`, backdrop } };
}
