import type { IconName } from './components/Icon';

/** The bottom tabs by route name: their labels and icons, in every navigation style. */
export const TABS: Record<string, { label: string; icon: IconName; iconActive: IconName }> = {
  index: { label: 'Home', icon: 'home-outline', iconActive: 'home' },
  search: { label: 'Search', icon: 'search-outline', iconActive: 'search' },
  library: { label: 'Library', icon: 'albums-outline', iconActive: 'albums' },
};
