import { useMemo } from 'react';
import { PixelRatio, Platform } from 'react-native';
import { useStore } from 'zustand';

import { sizedArtworkUrl } from './api';
import { normalizeServerUrl, settingsStore } from './settings';

export type ImageSource = { uri: string; headers?: Record<string, string> };

/**
 * Headers that authorise a request for `url`, or undefined. The access token is only ever sent to the
 * configured server, never to other hosts or to local file:// URIs.
 */
export function authHeadersFor(url: string): Record<string, string> | undefined {
  const { serverUrl, accessToken } = settingsStore.getState();
  if (!accessToken) return undefined;
  const base = normalizeServerUrl(serverUrl);
  if (!base || (url !== base && !url.startsWith(`${base}/`))) return undefined;
  return { Authorization: `Bearer ${accessToken}` };
}

/**
 * Web: the page is cross-origin isolated (COEP require-corp, for SQLite), so a plain <img> from another origin (a
 * Subsonic server's covers) is blocked. With any header, expo-image fetches the image in CORS mode instead, which
 * such servers allow.
 */
const CORS_FETCH = { Accept: 'image/*' };

/** Web: an http(s) URL on another origin than the page. */
export function isCrossOrigin(uri: string): boolean {
  if (Platform.OS !== 'web' || typeof location === 'undefined' || !/^https?:\/\//i.test(uri)) return false;
  return !uri.startsWith(`${location.origin}/`);
}

/** expo-image source for a URI, with the token attached when the URI is on the configured server. */
export function imageSourceFor(uri: string): ImageSource {
  // Web: the session cookie authorises plain <img> loads (cached by the browser); headers would make
  // expo-image fetch every cover through JS instead.
  const headers = Platform.OS === 'web' ? (isCrossOrigin(uri) ? CORS_FETCH : undefined) : authHeadersFor(uri);
  return headers ? { uri, headers } : { uri };
}

/**
 * Native image views downsample on their own, so on a phone the original URL is kept by default (one cache entry per
 * cover); the cost is that a 48 pt row thumbnail downloads and decodes the full original. Building with
 * `EXPO_PUBLIC_NATIVE_SIZED_COVERS=1` asks the server's resize buckets there too, as the web does, to measure whether that
 * lowers the memory and decode work of long lists (docs/PERFORMANCE.md). Unset, nothing changes.
 */
const NATIVE_SIZED_COVERS = process.env.EXPO_PUBLIC_NATIVE_SIZED_COVERS === '1';

/**
 * The URL of a cover sized for a slot `width` points wide. Browsers decode an image at its full size, so a thumbnail
 * showing a 3000px original holds ~36 MB each; the server keeps scaled copies, so the web always asks for one (see the
 * flag above for native).
 */
export function imageUriForWidth(uri: string, width: number | undefined): string {
  if ((Platform.OS !== 'web' && !NATIVE_SIZED_COVERS) || !width) return uri;
  return sizedArtworkUrl(uri, Math.ceil(width * PixelRatio.get()));
}

/**
 * Hook form: re-renders when the server or token changes, so cached image sources pick up new credentials.
 * `width` is the width the image is shown at, in points (see `imageUriForWidth`).
 */
export function useImageSource(uri: string | null | undefined, width?: number): ImageSource | null {
  const serverUrl = useStore(settingsStore, (s) => s.serverUrl);
  const accessToken = useStore(settingsStore, (s) => s.accessToken);
  const sizedUri = uri ? imageUriForWidth(uri, width) : uri;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- credentials are read from the store; deps mark when to rebuild
  return useMemo(() => (sizedUri ? imageSourceFor(sizedUri) : null), [sizedUri, serverUrl, accessToken]);
}
