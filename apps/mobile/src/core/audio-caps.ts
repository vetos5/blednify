import type { UsbFormat } from './usb-sound-pure';
import { dolbyCodec, type AudioCaps, type SourceInfo } from './stream-quality-pure';

let webCaps: AudioCaps | undefined;

export function getAudioCaps(source?: SourceInfo): AudioCaps | null {
  if (typeof document !== 'undefined') {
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
  return null;
}

export const bitPerfectUsbFormats = (): UsbFormat[] => [];
export const hasBitPerfectUsb = (): boolean => bitPerfectUsbFormats().length > 0;
