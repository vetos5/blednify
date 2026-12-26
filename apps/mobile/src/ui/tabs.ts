import type { IconName } from './components/Icon';
import { msg } from '@/i18n';

/** The bottom tabs by route name: their labels and icons, in every navigation style. */
export const TABS: Record<string, { label: string; icon: IconName; iconActive: IconName }> = {
  index: { label: msg('Home'), icon: 'home-outline', iconActive: 'home' },
  search: { label: msg('Search'), icon: 'search-outline', iconActive: 'search' },
  library: { label: msg('Library'), icon: 'albums-outline', iconActive: 'albums' },
};
