import { Platform } from 'react-native';

import { PLATFORM_KEY, resolvePlatform, type WebPlatform } from './platform-pure';

export type { WebPlatform };

function read(): WebPlatform | null {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined') return null;
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(PLATFORM_KEY);
  } catch {
    // Storage blocked (private mode): no kept override.
  }
  const { platform, store } = resolvePlatform({
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
    search: typeof location === 'undefined' ? '' : location.search,
    stored,
  });
  try {
    if (store === 'clear') localStorage.removeItem(PLATFORM_KEY);
    else if (store) localStorage.setItem(PLATFORM_KEY, store);
  } catch {
    // Not kept; the override still applies to this page load.
  }
  return platform;
}

/**
 * What the web app runs on: iPhone/iPad Safari (the Apple look), Android, or a desktop browser; null in the native apps.
 * Fixed for the page's life. Test it with `?platform=ios|android|desktop` (kept; `?platform=auto` clears it).
 */
export const webPlatform: WebPlatform | null = read();

/** The Apple (Liquid Glass) flavour of the web app: iPhone and iPad Safari, installed or not. */
export const isIosWeb = webPlatform === 'ios';
