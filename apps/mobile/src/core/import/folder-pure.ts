import { t } from '@/i18n';

/** SAF may use a volume-prefixed document ID as the root folder's name. Keep only its folder label. */
export function folderRootName(name: string): string {
  return name.replace(/^(?:primary|home|[\da-f]{4}-[\da-f]{4}):/i, '') || t('Imported folder');
}

/** Names in this index are lowercased once for the whole directory. */
export function getFolderSidecars<T>(files: ReadonlyMap<string, T>, audioName: string): { cover?: T; lyrics?: T } {
  const stem = audioName.replace(/\.[^.]+$/, '').toLowerCase();
  return { cover: files.get('cover.jpg') ?? files.get('folder.jpg'), lyrics: files.get(stem + '.lrc') };
}

/** Android reports playlist files as audio (audio/x-mpegurl), but they are lists of songs, not songs. */
export function isPlaylistFile(name: string, mimeType?: string | null): boolean {
  return /\.(m3u8?|pls)$/i.test(name) || /mpegurl|scpls/i.test(mimeType ?? '');
}
