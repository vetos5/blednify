import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { apiGet, queryString, type ApiPage, type ApiTrack } from './api';
import { fetchAllPages } from './catalog-pure';
import { getDb } from './db';
import { useLocalTracks } from './library';
import { libKeys } from './query-client';
import { useServerBase, useSettings } from './settings';
import { fromApiTrack, resolveTrack, useResolveCtx } from './tracks';

export type FolderEntry = { kind: 'folder'; name: string } | { kind: 'track'; path: string; track: ApiTrack };

export function fetchServerFolders(base: string, folder: string, flat: boolean, signal?: AbortSignal) {
  return fetchAllPages((offset) => apiGet<ApiPage<FolderEntry>>(
    base, '/api/folders' + queryString({ folder, flat: Number(flat), limit: 200, offset }), signal,
  ));
}


export async function fetchLocalSourcePaths() {
  const db = await getDb();
  return db.getAllAsync<{ id: string; source_path: string | null }>('SELECT id, source_path FROM local_tracks');
}

export function useFolders(server: boolean, path: string) {
  const localTracks = useLocalTracks();
  const base = useServerBase();
  const { serverKind } = useSettings();
  const ctx = useResolveCtx();
  const local = useQuery({
    queryKey: [...libKeys.local, 'paths'],
    queryFn: fetchLocalSourcePaths,
    enabled: !server,
  });
  const remote = useQuery({
    queryKey: ['folders', base, path],
    queryFn: ({ signal }) => fetchServerFolders(base, path, false, signal),
    enabled: server && !!base && serverKind === 'blednify',
  });

  const data = useMemo(() => {
    if (server) {
      return {
        folders: remote.data?.flatMap((entry) => entry.kind === 'folder' ? [{ name: entry.name }] : []) ?? [],
        tracks: remote.data?.flatMap((entry) => entry.kind === 'track' ? [resolveTrack(fromApiTrack(entry.track, base), ctx)] : []) ?? [],
      };
    }
    const prefix = path ? path + '/' : '';
    const sources = new Map(local.data?.map(({ id, source_path }) => [id, source_path]));
    const names = new Set<string>();
    const tracks = [];
    for (const track of localTracks) {
      if (track.origin !== 'local') continue;
      const source = sources.get(track.id) ?? '';
      if (!source.startsWith(prefix)) continue;
      const tail = source.slice(prefix.length);
      const separator = tail.indexOf('/');
      if (separator < 0) tracks.push(track);
      else names.add(tail.slice(0, separator));
    }
    return { folders: [...names].sort((a, b) => a.localeCompare(b)).map((name) => ({ name })), tracks };
  }, [server, remote.data, local.data, localTracks, base, ctx, path]);

  const active = server ? remote : local;
  return { ...data, isLoading: active.isLoading, isError: active.isError, retry: () => void active.refetch() };
}
