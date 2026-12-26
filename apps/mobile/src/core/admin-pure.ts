// The pure part of the admin client (core/admin.ts): how a request to the server's admin endpoints is put together, how
// an error answer is worded, and the names and limits of uploads. No fetch, no stores, so it is unit-tested
// (test/admin.test.ts).
import { ApiError } from './api-error';
import type { AppTrack } from './types';
import { extForMime, extOf } from './util';
import { t } from '@/i18n';

/** An admin request, ready for `fetch` (add a `signal`) or an XHR. Throws an `ApiError` when it can't be made. */
export function buildAdminRequest(
  method: 'POST' | 'PATCH' | 'DELETE',
  path: string,
  opts: { base: string; token: string; body?: unknown },
): { url: string; init: { method: string; headers: Record<string, string>; body: string | undefined } } {
  const token = opts.token.trim();
  if (!opts.base) throw new ApiError(t('No server configured'));
  if (!token) throw new ApiError(t('Enter the admin token in Settings'));
  return {
    url: opts.base + path,
    init: {
      method,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    },
  };
}

/** The message for a failed admin answer: its own `error` text when it sent one, else the status. */
export function adminErrorText(status: number, body: unknown): string {
  if (status === 401) return t('Admin token was rejected');
  const error = (body as { error?: unknown } | null)?.error;
  return typeof error === 'string' ? error : `HTTP ${status}`;
}

/** What a failed token check means: an older server (no endpoint) or one without ADMIN_TOKEN. Null = say the error itself. */
export function adminCheckError(status: number | null): string | null {
  if (status === 404) return t('Server is too old for uploads; update it');
  if (status === 403) return t('Uploads are disabled: set ADMIN_TOKEN on the server');
  return null;
}

/** The message for a failed upload (a multipart POST, so a proxy's 413 has no JSON body to read). */
export function uploadErrorText(status: number, body: { error?: unknown } | null): string {
  if (status === 401) return t('Admin token was rejected');
  if (status === 413 && !body?.error) return t('File is larger than the server allows');
  return typeof body?.error === 'string' ? body.error : `HTTP ${status}`;
}

/** Whether a file is over the server's limit (an unknown or zero limit never blocks). */
export const isTooBig = (sizeBytes: number, maxBytes: number | undefined): boolean => !!maxBytes && sizeBytes > maxBytes;

export const tooBigText = (maxBytes: number): string => t('Larger than the server limit ({size} MB)', { size: Math.round(maxBytes / 1048576) });

const safeName = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim();

/** The server file name for an imported track: "Artist - Title.ext" (just the title when the artist is unknown). */
export function uploadFileName(t: Pick<AppTrack, 'artist' | 'title' | 'localUri' | 'mimeType'>): string {
  const ext = extOf(t.localUri ?? '') || extForMime(t.mimeType);
  const stem = safeName(t.artist && t.artist !== 'Unknown Artist' ? `${t.artist} - ${t.title}` : t.title) || 'upload';
  return `${stem}.${ext}`;
}

/** The name and type to send for a file the picker returned (a missing name or a non-audio type are replaced). */
export function pickedUploadName(name: string | null | undefined, mimeType: string | null | undefined): string {
  return name || `upload.${extOf(name ?? '') || extForMime(mimeType)}`;
}

export const pickedUploadMime = (mimeType: string | null | undefined): string =>
  mimeType?.startsWith('audio/') ? mimeType : 'application/octet-stream';
