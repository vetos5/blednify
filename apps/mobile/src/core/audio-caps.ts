import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

import { dolbyCodec, type AudioCaps, type SourceInfo } from './stream-quality-pure';

const native = Platform.OS === 'android'
  ? requireOptionalNativeModule<{ getCapabilities(): AudioCaps }>('AudioCaps')
  : null;

let webCaps: AudioCaps | undefined;

export function getAudioCaps(source?: SourceInfo): AudioCaps | null {
  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    const audio = document.createElement('audio');
    const supports = (codec: string) => !!audio.canPlayType(`audio/mp4; codecs="${codec}"`);
    webCaps ??= {
      ac3: supports('ac-3'),
      eac3: supports('ec-3'),
      // Browser media APIs do not report JOC object decoding separately.
      eac3Joc: false,
      ac4: supports('ac-4'),
      truehd: !!audio.canPlayType('audio/x-matroska; codecs="truehd"'),
      spatializer: { available: false, enabled: false },
    };
    const codec = source && dolbyCodec(source);
    if (codec && source?.mimeType && source.mimeType !== 'audio/mp4') {
      return { ...webCaps, [codec]: !!audio.canPlayType(source.mimeType) && webCaps[codec] };
    }
    return webCaps;
  }
  try {
    return native?.getCapabilities() ?? null;
  } catch {
    // Old native builds and devices where the codec service is unavailable keep their previous behavior.
    return null;
  }
}
