// Which kind of device the web app runs on, from what the browser says. Pure, so it can be tested.

/** The web app's device flavours: iPhone/iPad Safari (Apple look), Android browsers, and desktop browsers. */
export type WebPlatform = 'ios' | 'android' | 'desktop';

/** localStorage key of the test override (`?platform=ios` and friends persist here). */
export const PLATFORM_KEY = 'blednify.platform';

const PLATFORMS: readonly WebPlatform[] = ['ios', 'android', 'desktop'];

/**
 * The device from its user agent. iPhones and iPods say so; iPadOS 13+ pretends to be a Mac, which only a touch screen
 * gives away (a real Mac has no touch points).
 */
export function detectPlatform(userAgent: string, maxTouchPoints: number): WebPlatform {
  if (/iPhone|iPad|iPod/.test(userAgent)) return 'ios';
  if (/Macintosh/.test(userAgent) && maxTouchPoints > 1) return 'ios';
  if (/Android/.test(userAgent)) return 'android';
  return 'desktop';
}

/** A platform name, or null when it is none of them. */
export function parsePlatform(raw: string | null | undefined): WebPlatform | null {
  return PLATFORMS.find((p) => p === raw) ?? null;
}

/**
 * The test override from the URL's query: `?platform=ios|android|desktop` forces that platform (and is kept for later
 * visits), `?platform=auto` drops a kept one. Without the parameter, the kept value (if valid) applies.
 */
export function resolveOverride(search: string, stored: string | null): { platform: WebPlatform | null; store: WebPlatform | 'clear' | null } {
  const param = new URLSearchParams(search).get('platform');
  if (param === 'auto') return { platform: null, store: 'clear' };
  const asked = parsePlatform(param);
  if (asked) return { platform: asked, store: asked };
  return { platform: parsePlatform(stored), store: null };
}

/** The platform to run as: the override if there is one, else the detected one. */
export function resolvePlatform(input: { userAgent: string; maxTouchPoints: number; search: string; stored: string | null }): {
  platform: WebPlatform;
  store: WebPlatform | 'clear' | null;
} {
  const override = resolveOverride(input.search, input.stored);
  return { platform: override.platform ?? detectPlatform(input.userAgent, input.maxTouchPoints), store: override.store };
}
