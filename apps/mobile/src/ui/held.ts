/**
 * Words for the confirm sheet a held rescan shows (see `/api/rescan` in docs/API.md). Pure, so the counts are
 * tested (test/held.test.ts). Held songs with an identical copy elsewhere follow that copy when the admin
 * confirms (likes and playlists keep them); only the rest are really removed.
 */
import { plural } from './format';
import { t, tn } from '@/i18n';

export type HeldScan = { held: number; heldFolders?: string[]; heldWithCopy?: number };

export type HeldConfirm = { title: string; message: string; confirmLabel: string; destructive: boolean };

export function heldConfirm({ held, heldFolders, heldWithCopy }: HeldScan): HeldConfirm {
  const withCopy = Math.min(Math.max(heldWithCopy ?? 0, 0), held);
  const removed = held - withCopy;
  // Older servers don't name the folders.
  const where = heldFolders?.length
    ? `\n\n${t('Missing from: {folders}', { folders: `${heldFolders.map((d) => d || t('the music folder itself')).join(', ')}${heldFolders.length >= 5 ? ', …' : ''}` })}`
    : '';
  const mount = t('Their files are no longer in the server’s music folder. If a drive or folder isn’t mounted, mount it and rescan instead.');
  const title = tn('{count} song missing on the server', '{count} songs missing on the server', held);
  if (removed === 0)
    return {
      title,
      message: `${mount} ${t('Each of them has an identical copy elsewhere in the library: confirming moves them onto their copies, and likes and playlists keep them.')}${where}`,
      confirmLabel: t('Use the copies'),
      destructive: false,
    };
  const copies = withCopy
    ? ` ${tn('{count} song has an identical copy elsewhere and will move onto it;', '{count} songs have an identical copy elsewhere and will move onto it;', withCopy)} ${tn('the other {count} song will be removed, also from likes and playlists on every device.', 'the other {count} songs will be removed, also from likes and playlists on every device.', removed)}`
    : ` ${t('Removing them also takes them out of likes and playlists on every device.')}`;
  return { title, message: `${mount}${copies}${where}`, confirmLabel: t('Remove'), destructive: true };
}
