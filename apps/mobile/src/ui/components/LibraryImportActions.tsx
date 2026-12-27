import { router } from 'expo-router';
import { networkStorageSupported } from '@/core/sources/runtime';
import { Directory } from 'expo-file-system';
import { useEffect, useState } from 'react';

import { formatBytes } from '@/core';
import {
  autoCheckFolderEnabled, folderImportSupported, importFolderSongs, pickImportFolder,
  rememberFolder, rememberedFolder, scanImportFolder, setAutoCheckFolder,
} from '@/core/import/folder';
import { receiver, watchReceivedMusic } from '@/core/import/receive';
import { errorMessage, importMusic } from '@/ui/actions';
import { plural } from '@/ui/format';
import { hasFilePicker } from '@/ui/tv/tv';
import { dismissToast, showSheet, showToast, updateToast } from '@/ui/overlay';
import { SheetAction, SheetHeader } from './ActionSheet';
import { confirm } from './ConfirmSheet';
import { ReceiveSheet } from './ReceiveSheet';

/** Music can come from a file picker, or (a TV without one) over Wi-Fi. */
export const canImport = hasFilePicker || !!receiver;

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
    // A folder deleted since it was chosen lists as empty, which reads as "nothing in it".
    if (!pick && !directory.exists) {
      if (!automatic) showToast('That folder is gone. Add it again.', 'error');
      return;
    }
    toast = showToast('Checking folder…', 'progress', { label: 'Cancel', onPress: () => controller.abort() });
    const { songs, bytes, skipped } = await scanImportFolder(directory, controller.signal);
    if (controller.signal.aborted) return;
    if (pick) rememberFolder(directory);
    if (!songs.length) {
      if (!automatic) showToast(skipped ? 'No new songs in this folder' : 'No audio files in this folder');
      return;
    }
    confirm({
      title: `Copy ${plural(songs.length, 'song')}?`,
      message: `Songs and their sidecar files will be copied into the app. The copy uses about ${formatBytes(bytes)} of space.`,
      confirmLabel: 'Copy songs',
      onConfirm: () => void copy(songs),
    });
  } catch (e) {
    if (!/picker was cancelled/i.test(errorMessage(e))) {
      showToast(pick ? 'Could not read this folder' : 'Folder access was lost. Pick the folder again.', 'error');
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
  const action = { label: 'Cancel', onPress: () => controller.abort() };
  let toast = showToast(`Copying 0 of ${songs.length}…`, 'progress', action);
  try {
    const { imported, skipped } = await importFolderSongs(songs, controller.signal, (done) => {
      const message = `Copying ${done} of ${songs.length}…`;
      if (!updateToast(toast, message)) toast = showToast(message, 'progress', action);
    });
    const result = `Copied ${plural(imported, 'song')}` + (skipped ? ` · ${skipped} skipped` : '');
    showToast(controller.signal.aborted ? `Stopped · ${result}` : result, imported ? 'success' : 'info');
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
      <SheetHeader title="Import music" />
      {hasFilePicker ? <SheetAction icon="musical-notes-outline" label="Add files" onPress={importMusic} /> : null}
      {folderImportSupported && hasFilePicker ? <SheetAction icon="folder-open-outline" label="Add a folder" onPress={() => void importFolder(true)} /> : null}
      {receiver ? <SheetAction icon="wifi-outline" label="Receive over Wi-Fi" onPress={() => showSheet(<ReceiveSheet />)} /> : null}
      {networkStorageSupported ? <SheetAction icon="server-outline" label="Network storage" onPress={() => router.push({ pathname: '/settings/[page]', params: { page: 'network-storage' } })} /> : null}
      {saved ? (
        <>
          <SheetAction icon="refresh" label="Check for new songs" onPress={() => void importFolder(false)} />
          <SheetAction icon={automatic ? 'checkmark' : 'time-outline'} label="Check folder at app start" keepOpen onPress={() => {
            setAutoCheckFolder(!automatic);
            setAutomatic(!automatic);
          }} />
        </>
      ) : null}
    </>
  );
}

export function openLibraryImport() {
  if (folderImportSupported || networkStorageSupported) showSheet(<ImportActions />);
  else void importMusic();
}

export function StartupFolderCheck() {
  useEffect(() => watchReceivedMusic((result) => {
    if (!result) showToast('Could not import received music', 'error');
    else showToast(`Received ${plural(result.imported, 'song')}` + (result.skipped ? ` · ${result.skipped} skipped` : ''));
  }), []);
  useEffect(() => {
    if (!folderImportSupported || !autoCheckFolderEnabled()) return;
    const timer = setTimeout(() => void importFolder(false, true), 1500);
    return () => clearTimeout(timer);
  }, []);
  return null;
}
