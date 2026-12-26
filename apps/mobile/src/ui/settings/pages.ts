/** The pages behind the Settings menu, by their route param (`/settings/<page>`), with their titles. */
export const SETTINGS_PAGES = {
  server: 'Server',
  navigation: 'Navigation and effects',
  playback: 'Playback',
  sound: 'Sound',
  downloads: 'Downloads',
  'network-storage': 'Network storage',
  stats: 'Stats and scrobbling',
  backup: 'Library backup',
  admin: 'Admin',
  about: 'About',
} as const;

export type SettingsPage = keyof typeof SETTINGS_PAGES;

/** The page a route param names; null for one that doesn't exist (an old or mistyped link). */
export function settingsPageOf(param: string | string[] | undefined): SettingsPage | null {
  return typeof param === 'string' && Object.hasOwn(SETTINGS_PAGES, param) ? (param as SettingsPage) : null;
}
