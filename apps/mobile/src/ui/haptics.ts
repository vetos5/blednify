import * as Haptics from 'expo-haptics';

import { vibrationStore } from '@/core';

import { isTv } from './tv/tv';

const swallow = () => {};

/** Settings → Navigation and effects → Vibration silences all of them, so nothing else may call expo-haptics. */
function play(effect: () => Promise<void>): void {
  // A remote has nothing to vibrate.
  if (vibrationStore.getState().on && !isTv) void effect().catch(swallow);
}

/** Fire-and-forget haptic helpers — never block UI on the haptics promise. */
export const haptics = {
  tap: () => play(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  press: () => play(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)),
  select: () => play(() => Haptics.selectionAsync()),
  success: () => play(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  warn: () => play(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)),
};
