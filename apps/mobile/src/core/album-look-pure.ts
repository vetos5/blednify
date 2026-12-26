/** A custom look for one album, as stored: which images, accent and title typeface. Pure; see album-look.ts. */

export type TitleFont = 'serif' | 'mono' | 'condensed' | 'pixel';
export const TITLE_FONTS: readonly TitleFont[] = ['serif', 'mono', 'condensed', 'pixel'];

export type AlbumLook = {
  /** File names inside the app's own store (never a path). */
  poster?: string;
  logo?: string;
  /** `#RRGGBB`, or 'none' for no accent color; absent = the cover's own. */
  accent?: string;
  font?: TitleFont;
};

export type AlbumLooks = [string, AlbumLook][];

export const MAX_ALBUM_LOOKS = 200;
const FILE_NAME = /^[a-z0-9]{8,32}\.(jpg|png|webp)$/;

export const albumLookKey = (origin: string, albumId: string) => `${origin}:${albumId}`;

/** A look with only its valid fields; null when nothing is left of it. */
export function cleanLook(v: unknown): AlbumLook | null {
  if (!v || typeof v !== 'object') return null;
  const l = v as Record<string, unknown>;
  const out: AlbumLook = {};
  if (typeof l.poster === 'string' && FILE_NAME.test(l.poster)) out.poster = l.poster;
  if (typeof l.logo === 'string' && FILE_NAME.test(l.logo)) out.logo = l.logo;
  if (typeof l.accent === 'string' && (l.accent === 'none' || /^#[0-9A-F]{6}$/.test(l.accent))) out.accent = l.accent;
  if (typeof l.font === 'string' && (TITLE_FONTS as readonly string[]).includes(l.font)) out.font = l.font as TitleFont;
  return Object.keys(out).length ? out : null;
}

export function parseAlbumLooks(raw: string | null | undefined): AlbumLooks {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    const out: AlbumLooks = [];
    for (const item of data) {
      if (!Array.isArray(item) || typeof item[0] !== 'string' || item[0].length > 300) continue;
      const look = cleanLook(item[1]);
      if (look) out.push([item[0], look]);
    }
    return out.slice(-MAX_ALBUM_LOOKS);
  } catch {
    return [];
  }
}

export const filesOf = (look: AlbumLook | null | undefined): string[] => [look?.poster, look?.logo].filter((f): f is string => !!f);

/**
 * `looks` with `key` changed (a field set to undefined is removed, an empty look drops out) and the files no look names
 * any more, which the caller deletes.
 */
export function changeLook(looks: AlbumLooks, key: string, patch: AlbumLook | null, cap = MAX_ALBUM_LOOKS): { looks: AlbumLooks; dropped: string[] } {
  const before = looks.find(([k]) => k === key)?.[1];
  const after = patch === null ? null : cleanLook({ ...before, ...patch });
  const rest = looks.filter(([k]) => k !== key);
  const all: AlbumLooks = after ? [...rest, [key, after]] : rest;
  const kept = all.slice(-cap);
  const used = new Set(kept.flatMap(([, l]) => filesOf(l)));
  const dropped = [before, after, ...all.slice(0, all.length - kept.length).map(([, l]) => l)].flatMap(filesOf).filter((f) => !used.has(f));
  return { looks: kept, dropped: [...new Set(dropped)] };
}

/** What the first bytes say an image is; null for anything else. */
export function imageTypeOf(b: ArrayLike<number>): 'png' | 'jpg' | 'webp' | null {
  if (b.length < 12) return null;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'webp';
  return null;
}
