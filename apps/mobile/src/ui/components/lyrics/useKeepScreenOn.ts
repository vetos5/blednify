import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { Platform } from 'react-native';

let runs = 0;

/** Holds the screen on while `enabled` and this screen is the one on top. */
export function useKeepScreenOn(enabled: boolean): void {
  useFocusEffect(
    useCallback(() => {
      if (!enabled) return;
      // A tag of its own per hold: a late answer for an old one must not undo a newer one.
      const tag = `lyrics-${++runs}`;
      let released = false;
      const release = () => void deactivateKeepAwake(tag).catch(() => undefined);
      const acquire = () =>
        void activateKeepAwakeAsync(tag)
          .then(() => released && release())
          // A browser without the Wake Lock API, or one that refuses it: the screen just sleeps as usual.
          .catch(() => undefined);
      acquire();
      // A browser drops the lock when the page is hidden.
      const again = () => document.visibilityState === 'visible' && acquire();
      if (Platform.OS === 'web') document.addEventListener('visibilitychange', again);
      return () => {
        released = true;
        if (Platform.OS === 'web') document.removeEventListener('visibilitychange', again);
        release();
      };
    }, [enabled]),
  );
}
