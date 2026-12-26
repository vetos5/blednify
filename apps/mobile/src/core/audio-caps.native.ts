import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

import type { AudioCaps } from './stream-quality-pure';

const native = Platform.OS === 'android'
  ? requireOptionalNativeModule<{ getCapabilities(): AudioCaps }>('AudioCaps')
  : null;

export function getAudioCaps(): AudioCaps | null {
  try {
    return native?.getCapabilities() ?? null;
  } catch {
    // Older builds and devices without a codec service have no capability information.
    return null;
  }
}
