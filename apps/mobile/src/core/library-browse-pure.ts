import { splitCredit } from '../../../server/src/artists';
import type { AppTrack } from './types';

/** The live catalog supplies current metadata, with downloaded tracks still available offline. */
export function combineBrowseTracks<T extends { key: string }>(device: readonly T[], server: readonly T[]): T[] {
  const serverKeys = new Set(server.map((track) => track.key));
  return [...device.filter((track) => !serverKeys.has(track.key)), ...server];
}

/** Same separators, spelling rules and duplicate handling as a multi-artist server credit. */
export const composerCredits = (track: AppTrack) => track.composer ? splitCredit(track.composer, true) : [];

export function browseComposers(tracks: AppTrack[]): { name: string; tracks: AppTrack[] }[] {
  const groups = new Map<string, { name: string; tracks: AppTrack[] }>();
  for (const track of tracks) {
    for (const { name, key } of composerCredits(track)) {
      const group = groups.get(key) ?? { name, tracks: [] };
      group.tracks.push(track);
      groups.set(key, group);
    }
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Group once per catalog change, never while rendering a track row. */
export function browseGenres(tracks: AppTrack[]): { name: string; tracks: AppTrack[] }[] {
  const groups = new Map<string, { name: string; tracks: AppTrack[] }>();
  for (const track of tracks) {
    const seen = new Set<string>();
    for (const part of (track.genre ?? '').split(/[;,]/)) {
      const name = part.trim().replace(/\s+/g, ' ');
      const key = name.toLocaleLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const group = groups.get(key) ?? { name, tracks: [] };
      group.tracks.push(track);
      groups.set(key, group);
    }
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function browseYears(tracks: AppTrack[]): { decade: number; years: { year: number; tracks: AppTrack[] }[] }[] {
  const years = new Map<number, AppTrack[]>();
  for (const track of tracks) {
    const year = track.year;
    if (year == null || !Number.isInteger(year) || year < 1) continue;
    const group = years.get(year) ?? [];
    group.push(track);
    years.set(year, group);
  }
  const decades = new Map<number, { year: number; tracks: AppTrack[] }[]>();
  for (const [year, entries] of years) {
    const decade = Math.floor(year / 10) * 10;
    const group = decades.get(decade) ?? [];
    group.push({ year, tracks: entries });
    decades.set(decade, group);
  }
  return [...decades].sort(([a], [b]) => b - a).map(([decade, group]) => ({ decade, years: group.sort((a, b) => b.year - a.year) }));
}

export function newestRelease<T extends { year: number | null }>(albums: readonly T[]): T | undefined {
  let newest: T | undefined;
  let year = 0;
  for (const album of albums) {
    if (album.year !== null && Number.isInteger(album.year) && album.year > year) {
      newest = album;
      year = album.year;
    }
  }
  return newest;
}
