/** Web links: a TV has no browser to open them in, so it shows the address to type on a phone. */
import { Linking } from 'react-native';

import { showToast } from '../overlay';
import { isTv } from './tv';

export function openLink(url: string): void {
  if (isTv) showToast({ title: 'Open on your phone', detail: url.replace(/^https?:\/\//, '') });
  else void Linking.openURL(url);
}
