import { Directory } from 'expo-file-system';
import { useEffect, useState } from 'react';

import { formatBytes } from '@/core';
import {
  autoCheckFolderEnabled, folderImportSupported, importFolderSongs, pickImportFolder,
  rememberFolder, rememberedFolder, scanImportFolder, setAutoCheckFolder,
} from '@/core/import/folder';
import { errorMessage, importMusic } from '@/ui/actions';
import { dismissToast, showSheet, showToast, updateToast } from '@/ui/overlay';
import { SheetAction, SheetHeader } from './ActionSheet';
import { confirm } from './ConfirmSheet';
import { t, tn } from '@/i18n';

let working = false;

async function importFolder(pick: boolean, automatic = false) {
  if (working) return;
  working = true;
  const controller = new AbortController();
  let toast: number | undefined;
  try {
    const uri = rememberedFolder();
    if (!pick && !uri) return;
    const directory = pick ? await pickImportFolder() : new Directory(uri!);
    toast = showToast(t('Checking folder…'), 'progress', { label: t('Cancel'), onPress: () => controller.abort() });
    const { songs, bytes, skipped } = await scanImportFolder(directory, controller.signal);
    if (controller.signal.aborted) return;
    if (pick) rememberFolder(directory);
    if (!songs.length) {
      if (!automatic) showToast(skipped ? t('No new songs in this folder') : t('No audio files in this folder'));
      return;
    }
    confirm({
      title: tn('Copy {count} song?', 'Copy {count} songs?', songs.length),
      message: t('Songs and their sidecar files will be copied into the app. The copy uses about {size} of space.', { size: formatBytes(bytes) }),
      confirmLabel: t('Copy songs'),
      onConfirm: () => void copy(songs),
    });
  } catch (e) {
    if (!/picker was cancelled/i.test(errorMessage(e))) {
      showToast(pick ? t('Could not read this folder') : t('Folder access was lost. Pick the folder again.'), 'error');
    }
  } finally {
    if (toast !== undefined) dismissToast(toast);
    working = false;
  }
}

async function copy(songs: Parameters<typeof importFolderSongs>[0]) {
  if (working) return;
  working = true;
  const controller = new AbortController();
  const action = { label: t('Cancel'), onPress: () => controller.abort() };
  let toast = showToast(t('Copying {done} of {total}…', { done: 0, total: songs.length }), 'progress', action);
  try {
    const { imported, skipped } = await importFolderSongs(songs, controller.signal, (done) => {
      const message = t('Copying {done} of {total}…', { done, total: songs.length });
      if (!updateToast(toast, message)) toast = showToast(message, 'progress', action);
    });
    const result = tn('Copied {count} song', 'Copied {count} songs', imported) + (skipped ? ` · ${t('{n} skipped', { n: skipped })}` : '');
    showToast(controller.signal.aborted ? t('Stopped · {result}', { result }) : result, imported ? 'success' : 'info');
  } finally {
    dismissToast(toast);
    working = false;
  }
}

function ImportActions() {
  const [automatic, setAutomatic] = useState(autoCheckFolderEnabled);
  const saved = folderImportSupported && !!rememberedFolder();
  return (
    <>
      <SheetHeader title={t('Import music')} />
      <SheetAction icon="musical-notes-outline" label={t('Add files')} onPress={importMusic} />
      {folderImportSupported ? <SheetAction icon="folder-open-outline" label={t('Add a folder')} onPress={() => void importFolder(true)} /> : null}
      {saved ? (
        <>
          <SheetAction icon="refresh" label={t('Check for new songs')} onPress={() => void importFolder(false)} />
          <SheetAction icon={automatic ? 'checkmark' : 'time-outline'} label={t('Check folder at app start')} keepOpen onPress={() => {
            setAutoCheckFolder(!automatic);
            setAutomatic(!automatic);
          }} />
        </>
      ) : null}
    </>
  );
}

export function openLibraryImport() {
  if (folderImportSupported) showSheet(<ImportActions />);
  else void importMusic();
}

export function StartupFolderCheck() {
  useEffect(() => {
    if (!folderImportSupported || !autoCheckFolderEnabled()) return;
    const timer = setTimeout(() => void importFolder(false, true), 1500);
    return () => clearTimeout(timer);
  }, []);
  return null;
}
