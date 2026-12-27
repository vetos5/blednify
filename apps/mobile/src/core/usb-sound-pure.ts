export type UsbReport =
  | { reason: 'active'; name: string; rate: number; bits: number }
  | { reason: 'pending' | 'no-usb' | 'other-output' | 'format' | 'source' | 'unavailable' };

export const usbSupported = (os: string, version: string | number) => os === 'android' && Number(version) >= 34;

export const usbSuspends = (report?: UsbReport) => report?.reason === 'active';

export function usbCaption(report?: UsbReport): string {
  switch (report?.reason) {
    case 'active': return `Bit-perfect · ${report.bits}-bit / ${report.rate / 1000} kHz to ${report.name}`;
    case 'no-usb': return 'Connect a USB DAC with Android bit-perfect support.';
    case 'other-output': return 'Android is using another output or could not confirm the USB route.';
    case 'format': return 'The USB DAC does not offer this exact PCM format.';
    case 'source': return 'The decoder did not supply the original integer PCM format.';
    case 'unavailable': return 'Android could not open the bit-perfect USB output.';
    default: return 'Waiting for Android to confirm the USB output.';
  }
}

export function usbFileCaption(opts: {
  android: boolean; supported: boolean; enabled: boolean; converted: boolean; inRoom: boolean; casting?: boolean; report?: UsbReport;
}): string | null {
  if (!opts.android) return null;
  if (!opts.supported) return 'Bit-perfect USB requires Android 14 or later.';
  if (!opts.enabled) return null;
  if (opts.casting) return 'Bit-perfect USB is paused while casting.';
  if (opts.inRoom) return 'Bit-perfect USB is paused while listening together.';
  if (opts.converted) return 'Bit-perfect USB needs the original file.';
  return usbCaption(opts.report);
}


export type UsbFormat = { rate: number; bits: number; channels: number };

/** Avoid an overlap if this song may select the direct output, including older tracks with missing metadata. */
export function mayUseUsb(
  offered: readonly UsbFormat[],
  track: { lossless?: boolean; sampleRate?: number | null; bitDepth?: number | null; channels?: number | null },
  converted: boolean,
): boolean {
  return !converted && track.lossless !== false && offered.some((format) =>
    (!track.sampleRate || track.sampleRate === format.rate) &&
    (!track.bitDepth || track.bitDepth === format.bits) &&
    (!track.channels || track.channels === format.channels));
}

export const usbOnLocalOutput = (supported: boolean, requested: boolean, inRoom: boolean, casting: boolean) =>
  supported && requested && !inRoom && !casting;

/** Release the system preference before the receiver starts or resumes playing under this sender. */
export async function releasePhoneForCast(
  clearMixer: () => Promise<void>,
  clearStatus: () => void,
  destroyPhone: () => void,
): Promise<void> {
  await clearMixer();
  clearStatus();
  destroyPhone();
}
