// The pure part of Android Auto (core/auto.ts): browse-tree nodes, list ids and request parsing. Nothing here touches
// native modules or the network, so it is unit-tested (test/auto-tree.test.ts).
import { sizedArtworkUrl, trackArtworkUrl, type ApiServerPlaylist } from './api';
import { albumFitsServer } from './cover-ids';
import type { ServerKind } from './settings';
import { dedupeByKey, resolveTrack } from './tracks';
import { stripUrlSecrets } from './url-secrets';
import type { AlbumView, AppTrack, ArtistView, Origin } from './types';
import { t, msg, tn } from '@/i18n';

/** Tracks per list in the car. Driving UIs cap long lists anyway; this keeps the snapshot small. */
export const LIST_CAP = 300;
/** Covers for the car's tiles; the server, Subsonic and Jellyfin all scale to this. */
export const ART_PX = 256;
export const SHUFFLE = '*shuffle';
export const SEP = '|';

/**
 * One browse node; `kids` or `lazy` makes it a folder. Mirrors AutoLibrary.walk on the native side.
 * `style` is how the folder shows its sub-folders (tiles or rows); songs are always rows.
 */
export type AutoNode = {
  id: string;
  title: string;
  sub?: string;
  play?: boolean;
  kids?: AutoNode[];
  lazy?: boolean;
  art?: string;
  style?: 'grid' | 'list';
  group?: string;
  kind?: 'album' | 'artist' | 'playlist';
};

export const LISTS = {
  recent: 'recent',
  liked: 'liked',
  offline: 'offline',
  newest: 'new',
  albums: 'albums',
  artists: 'artists',
  playlists: 'playlists',
} as const;
export const TABS = { home: 'tab:home', library: 'tab:library', albums: 'tab:albums', artists: 'tab:artists' } as const;
export const playlistList = (id: string) => `pl:${id}`;
export const mixList = (id: string) => `mix:${id}`;
/** A playlist kept on a Navidrome or Jellyfin server; listed when opened (lazy). */
export const serverPlaylistList = (id: string) => `spl:${id}`;
export const SERVER_PLAYLIST_GROUP = msg('On your server');
export const albumList = (origin: Origin, id: string) => `album:${origin}:${id}`;
export const artistList = (origin: Origin, id: string) => `artist:${origin}:${id}`;

/** `album:<origin>:<id>` / `artist:<origin>:<id>` → its parts (ids may contain colons). */
export function parseEntityList(list: string): { kind: 'album' | 'artist'; origin: Origin; id: string } | null {
  const m = /^(album|artist):(remote|local):(.+)$/.exec(list);
  return m ? { kind: m[1] as 'album' | 'artist', origin: m[2] as Origin, id: m[3]! } : null;
}

/** A play id is `<list>|<track key>`; the list part may itself contain `|` (a search), keys never do. */
export function splitPlayId(value: string): { list: string; key: string } | null {
  const at = value.lastIndexOf(SEP);
  return at > 0 ? { list: value.slice(0, at), key: value.slice(at + 1) } : null;
}

/**
 * A node's cover. A Navidrome or Jellyfin cover URL carries the server login; that never goes into the tree (the car's
 * copy on disk would hold it): `treePayloadJson` sends the login on its own, sealed by native, which appends it when
 * it fetches the cover.
 */
export const art = (uri: string | null | undefined): string | undefined => (uri ? stripUrlSecrets(sizedArtworkUrl(uri, ART_PX)) : undefined);

export const coverOf = (tracks: readonly AppTrack[]) => art(tracks.map((t) => resolveTrack(t)).find((t) => t.artworkUri)?.artworkUri);

export function trackNodes(list: string, tracks: readonly AppTrack[], shuffle: boolean, group?: string): AutoNode[] {
  // Resolved: downloads point at their saved cover, server songs at the current server.
  const unique = dedupeByKey(tracks).slice(0, LIST_CAP).map((t) => resolveTrack(t));
  const nodes: AutoNode[] = unique.map((t) => ({ id: `${list}${SEP}${t.key}`, title: t.title, sub: t.artist, art: art(t.artworkUri), group }));
  if (shuffle && unique.length > 1) nodes.unshift({ id: `${list}${SEP}${SHUFFLE}`, title: t('Shuffle all'), play: true, art: nodes[0]?.art, group });
  return nodes;
}

export function albumNode(a: AlbumView, group?: string): AutoNode {
  return { id: albumList(a.origin, a.id), title: a.title, sub: a.artist, art: art(a.artworkUri), lazy: true, kind: 'album', group };
}

export function artistNode(a: ArtistView): AutoNode {
  return { id: artistList(a.origin, a.id), title: a.name, art: art(a.artworkUri), lazy: true, kind: 'artist' };
}

/**
 * Albums of the recently played songs, most recent first. Given the saved server's `kind`, albums that server can't open
 * (the old server's, kept for a downloaded song) are left out (`albumFitsServer`); `identity` is the saved Subsonic login's.
 */
export function recentAlbums(recents: readonly AppTrack[], limit: number, kind?: ServerKind, identity: string | null = null): AlbumView[] {
  const seen = new Set<string>();
  const out: AlbumView[] = [];
  for (const t of recents) {
    const key = `${t.origin}:${t.albumId}`;
    if (!t.albumId || seen.has(key) || (kind && !albumFitsServer(kind, t, identity))) continue;
    seen.add(key);
    out.push({ id: t.albumId, origin: t.origin, title: t.album, artist: t.artist, artistId: t.artistId, year: t.year, trackCount: 0, durationMs: 0, artworkUri: t.artworkUri });
    if (out.length >= limit) break;
  }
  return out;
}

/** A server playlist as a lazy folder: its songs are only asked for when the car opens it. */
export function serverPlaylistNode(p: ApiServerPlaylist, base: string): AutoNode {
  return {
    id: serverPlaylistList(p.id),
    title: p.name,
    sub: tn('{count} song', '{count} songs', p.trackCount),
    art: p.artworkTrackId ? art(trackArtworkUrl(base, p.artworkTrackId)) : undefined,
    lazy: true,
    kind: 'playlist',
    group: t(SERVER_PLAYLIST_GROUP),
  };
}

/** `like` request: `1<key>` likes the song, `0<key>` unlikes it (native already flipped its icon). */
export function parseLikeRequest(value: string): { liked: boolean; key: string } | null {
  const flag = value[0];
  const key = value.slice(1);
  return (flag === '1' || flag === '0') && key ? { liked: flag === '1', key } : null;
}

export const byName = <T>(items: T[], name: (t: T) => string) => [...items].sort((a, b) => name(a).localeCompare(name(b), undefined, { sensitivity: 'base' }));

/** An album's songs in disc and track order (songs without numbers keep their relative order). */
export function sortAlbumTracks(tracks: readonly AppTrack[]): AppTrack[] {
  return [...tracks].sort((a, b) => (a.discNumber ?? 0) - (b.discNumber ?? 0) || (a.trackNumber ?? 0) - (b.trackNumber ?? 0));
}

/**
 * Everything a published tree needs besides the nodes: the login for server covers. A Blednify server takes the listen
 * token as a header (`Bearer …`); Subsonic and Jellyfin take theirs in the URL, so for them `urlSecret` (what
 * `urlSecretsOf` took out of a cover URL: `u=…&t=…&s=…` or `ApiKey=…&api_key=…`) goes as `?<urlSecret>`, which native appends
 * to the cover URLs it fetches. Native seals it before it writes the snapshot.
 */
export function treePayloadJson(tree: AutoNode[], base: string, token: string, urlAuth: boolean, urlSecret = ''): string {
  const auth = !base ? undefined : urlAuth ? (urlSecret ? `?${urlSecret}` : undefined) : token ? `Bearer ${token}` : undefined;
  return JSON.stringify({ tree, auth, authBase: auth ? base : undefined });
}

/** What JS knows about a lazy folder when the car opens it. */
export type BrowseAnswer = {
  items: AutoNode[];
  /** Not the folder's real content: a source didn't answer (server down, search without the server). */
  partial?: boolean;
};

/**
 * The answer to a native `browse` request. Native keeps the last real answer of every lazy folder on disk and shows it
 * when JS is slow to start, or answers with nothing; a `transient` answer (a partial list, or the "couldn't reach"
 * stand-in) is shown to the car that asked but never replaces that copy.
 */
export function browseAnswerJson(parent: string, items: AutoNode[], transient = false): string {
  return JSON.stringify(transient ? { parent, items, transient: true } : { parent, items });
}

/** The stand-in for a folder JS failed to list: downloads still play without a signal. */
export const offlineFallbackNodes = (): AutoNode[] => [
  { id: `${LISTS.offline}${SEP}${SHUFFLE}`, title: t("Couldn't reach your server"), sub: t('Shuffle your downloads instead'), play: true },
];
