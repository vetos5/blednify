import { Platform } from 'react-native';

import { isTv } from './tv/tv';

/** How to reach a song's menu here, then what to pick in it: a phone has ⋯, a remote holds OK, a mouse right-clicks. */
export function songMenuHint(wide: boolean, pick: string): string {
  const open = isTv ? 'Hold OK on' : wide && Platform.OS === 'web' ? 'Right-click' : 'Tap ⋯ on';
  return `${open} a song, then ${pick}.`;
}
