import * as Sharing from 'expo-sharing';
import type { ComponentRef, RefObject } from 'react';
import { Platform, type View } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import { msg } from '@/i18n';

/**
 * Shares a picture of `view` (a PNG): the system share sheet on phones; on the web the browser's share sheet where
 * it can share files, else a download.
 */
export async function shareViewImage(ref: RefObject<ComponentRef<typeof View> | null>, name: string, title: string): Promise<void> {
  if (!ref.current) throw new Error(msg('Nothing to share yet'));
  const view = ref as unknown as Parameters<typeof captureRef>[0];
  if (Platform.OS !== 'web') {
    const uri = await captureRef(view, { format: 'png', quality: 1, result: 'tmpfile', fileName: name });
    await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: title, UTI: 'public.png' });
    return;
  }
  const dataUri = await captureRef(view, { format: 'png', result: 'data-uri' });
  const blob = await (await fetch(dataUri)).blob();
  const file = new File([blob], `${name}.png`, { type: 'image/png' });
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
  if (nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title });
      return;
    } catch (e) {
      if ((e as { name?: string }).name === 'AbortError') return;
    }
  }
  const a = document.createElement('a');
  a.href = dataUri;
  a.download = `${name}.png`;
  a.click();
}
