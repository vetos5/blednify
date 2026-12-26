import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

import { playerStore } from '../../src/core/player/store';
import { settingsStore } from '../../src/core/settings';
import { changedWidgetAccount } from './account-pure';

type WidgetModule = {
  start(): Promise<void>;
  setHidden(hidden: boolean): Promise<void>;
};

const widget = Platform.OS === 'android' ? requireOptionalNativeModule<WidgetModule>('BlednifyWidget') : null;

if (widget) {
  void widget.start();
  let hiddenQueue: Set<string> | null = null;
  settingsStore.subscribe((settings, previous) => {
    if (!changedWidgetAccount(settings, previous)) return;
    // A server change can leave downloaded and already queued songs in the engine.
    // Keep old remote titles hidden even if that queue advances on its own.
    hiddenQueue ??= new Set(playerStore.getState().queue.map((song) => song.key));
    void widget.setHidden(true);
  });
  playerStore.subscribe((state, previous) => {
    const song = state.current;
    if (!hiddenQueue || !song || song.key === previous.current?.key) return;
    if (song.origin === 'remote' && hiddenQueue.has(song.key)) return;
    hiddenQueue = null;
    void widget.setHidden(false);
  });
}
