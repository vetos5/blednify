import type { CastDevice } from '../../../modules/cast';
import { create } from 'zustand';

import { trackStreamUrl } from '../api';
import { authHeadersFor, imageSourceFor } from '../auth';
import { currentRequestUrl, serverFetchOnce } from '../server-route';
import { libIndex } from '../lib-index';
import { getJellyfin, getServerBase, getSubsonic, settingsStore } from '../settings';
import { jellyfinStreamUrl } from '../jellyfin-pure';
import { subsonicStreamUrl } from '../subsonic';
import { resolveTrack } from '../tracks';
import type { AppTrack } from '../types';
import { nativeCast } from './audio';
import { castMime, UncastableError } from './cast-pure';

export { nativeCast };
export type { CastDevice };

export const castStore = create<{
  devices: CastDevice[]; name: string | null; busy: boolean; error: string | null; volume: number;
  /** A short note about what Cast did by itself; a new object each time, so a repeat shows again. */
  notice: { text: string } | null;
}>(() => ({ devices: [], name: null, busy: false, error: null, volume: 1, notice: null }));

export const castInUse = () => {
  const { name, busy } = castStore.getState();
  return !!name || busy;
};

export function discoverCast(requestPermission: () => Promise<boolean>) {
  let open = true;
  castStore.setState({ devices: [], error: null });
  void (async () => {
    if (!nativeCast) return;
    if (nativeCast.requiresPermission() && !await requestPermission()) {
      if (open) castStore.setState({ error: 'Allow local network access to find Cast devices.' });
      return;
    }
    if (open) nativeCast.discover();
  })().catch(() => { if (open) castStore.setState({ error: 'Could not start Cast discovery.' }); });
  return () => {
    open = false;
    nativeCast?.stopDiscovery();
  };
}

// By name: discovery reports devices in whatever order they answer, and a row that moves gets tapped by mistake.
nativeCast?.addListener('castDevices', ({ devices }) => castStore.setState({ devices: [...devices].sort((a, b) => a.name.localeCompare(b.name)) }));
nativeCast?.addListener('castDiscoveryError', () => castStore.setState({ error: 'Could not find Cast devices on this network.' }));

const RECEIVER = 'urn:x-cast:com.google.cast.receiver';
export const MEDIA = 'urn:x-cast:com.google.cast.media';

nativeCast?.addListener('castMessage', ({ channel, json }) => {
  if (channel !== RECEIVER) return;
  const level: unknown = JSON.parse(json).status?.volume?.level;
  if (typeof level === 'number' && Number.isFinite(level)) castStore.setState({ volume: level });
});

export async function setCastVolume(volume: number) {
  try {
    await nativeCast?.command('SET_VOLUME', Math.min(1, Math.max(0, volume)));
  } catch {
    castStore.setState({ error: 'Could not change Cast volume.' });
  }
}

type Source = { uri: string; headers?: Record<string, string> };
export type CastMedia = {
  contentId: string;
  contentType: string;
  streamType: 'BUFFERED';
  duration: number;
  expires: number;
  relayed?: boolean;
  customData: { owner: string; uid: number };
  metadata: { metadataType: 3; title: string; artist: string; albumName: string; images?: { url: string }[] };
  revoke(): void;
};

async function grant(id: string) {
  const base = getServerBase();
  const endpoint = `${base}/api/cast-url`;
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), 8_000);
  const response = await serverFetchOnce(endpoint, {
    method: 'POST',
    headers: { ...authHeadersFor(endpoint), 'Content-Type': 'application/json' },
    body: JSON.stringify({ id }),
    signal: abort.signal,
  }).finally(() => clearTimeout(timeout));
  if (response.status === 404 || response.status === 405) return null;
  if (response.status === 415) throw new UncastableError('it needs server audio conversion');
  if (!response.ok) throw new Error('The server could not prepare this song for Cast.');
  const data = await response.json() as { stream: string; artwork: string | null; contentType: string; expires: number };
  const asset = (path: string, kind: string) => {
    const separator = path.indexOf('?');
    const route = path.slice(0, separator);
    const query = path.slice(separator + 1);
    if (route !== `/api/cast/${id}/${kind}` || !/^expires=\d+&sig=[a-f0-9]{64}$/.test(query ?? '') || path.includes('#')) {
      throw new Error('The server returned an invalid Cast URL.');
    }
    return currentRequestUrl(base + path);
  };
  return {
    url: asset(data.stream, 'stream'), image: data.artwork ? asset(data.artwork, 'artwork') : undefined,
    mime: data.contentType, expires: data.expires,
  };
}

/**
 * Phone imports don't record what an .m4a holds, nor a FLAC's sample rate and bit depth; a server's download may
 * not either. Read from the file when the song is about to be cast.
 */
type FileFormat = { codec?: string | null; sampleRate?: number; bitDepth?: number; channels?: number };

async function localFormat(uri: string, mimeType: string): Promise<FileFormat | null> {
  const m4a = /^audio\/(mp4|x-m4a)$/.test(mimeType);
  if (!m4a && !/^audio\/(x-)?flac$/.test(mimeType)) return null;
  try {
    // Loaded only here: the importer brings the file system and tag readers with it.
    const [{ File }, { openReader }, { flacFormat, mp4Codec }] = await Promise.all([
      import('expo-file-system'), import('../import/importer'), import('../import/tags'),
    ]);
    const reader = openReader(new File(uri));
    try {
      return m4a ? { codec: await mp4Codec(reader) } : await flacFormat(reader);
    } finally {
      reader.close();
    }
  } catch {
    return null;
  }
}

export async function castMedia(track: AppTrack, source: Source | null, owner: string, uid: number): Promise<CastMedia> {
  if (!nativeCast) throw new Error('Cast is unavailable.');
  const t = resolveTrack(track);
  const native = nativeCast;
  const base = getServerBase();
  const serverTrack = t.origin === 'remote' && !t.localUri && !t.network && !!base;
  const blednify = settingsStore.getState().serverKind === 'blednify';
  const signed = serverTrack && blednify ? await grant(t.id) : null;
  const served = t.localUri ? libIndex.getState().downloads.get(t.key)?.served?.format?.toLowerCase() : null;
  const unknown = t.codec == null || t.sampleRate == null;
  const file = t.localUri && unknown ? await localFormat(t.localUri, t.mimeType) : null;
  let mime = signed?.mime ?? (served === 'mp3' ? 'audio/mpeg' : served === 'aac' ? 'audio/mp4' :
    castMime(t.mimeType, t.codec ?? file?.codec, t.channels ?? file?.channels, t.sampleRate ?? file?.sampleRate, t.bitDepth ?? file?.bitDepth));
  let uri = t.localUri || source?.uri;
  let headers = t.localUri ? undefined : source?.headers;
  let direct = signed?.url;
  if (serverTrack && !signed) {
    const subsonic = getSubsonic();
    const jellyfin = getJellyfin();
    // These endpoints stay on the phone because their query can contain a reusable login.
    let original = trackStreamUrl(base, t.id, null);
    if (!mime) {
      original = subsonic ? subsonicStreamUrl(base, subsonic, t.id, 256, true)
        : jellyfin ? jellyfinStreamUrl(base, jellyfin, t.id, 256, true, true)
        : `${original}?kbps=256&stereo=1`;
      mime = subsonic || jellyfin ? 'audio/mpeg' : 'audio/mp4';
    }
    headers = authHeadersFor(original);
    uri = currentRequestUrl(original);
    if (blednify && !subsonic && !jellyfin && !headers) direct = uri;
  }
  if (!mime) throw new UncastableError('unsupported audio format');
  if (!direct && !uri) throw new UncastableError("it isn't available right now");
  const relayed: string[] = [];
  const expose = async (file: string, contentType: string, headers: Record<string, string> = {}) => {
    const url = await native.expose(file, contentType, headers);
    relayed.push(url);
    return url;
  };
  const contentId = direct ?? await expose(uri!, mime, headers);
  let image = signed?.image;
  if (!signed && t.artworkUri) {
    const art = imageSourceFor(t.artworkUri);
    const ext = art.uri.split('?')[0].split('.').at(-1)?.toLowerCase();
    const type = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    image = await expose(art.uri, type, art.headers).catch(() => undefined);
  }
  return {
    contentId, contentType: mime, expires: signed?.expires ?? Math.floor(Date.now() / 1000) + 14_400, relayed: !direct, streamType: 'BUFFERED', duration: t.durationMs / 1000, customData: { owner, uid },
    metadata: { metadataType: 3, title: t.title, artist: t.artist, albumName: t.album, ...(image ? { images: [{ url: image }] } : {}) },
    revoke: () => relayed.forEach((url) => native.revoke(url)),
  };
}
