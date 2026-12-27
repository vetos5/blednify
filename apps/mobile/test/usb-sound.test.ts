import { describe, expect, test } from 'bun:test';

import { soundConfig } from '../src/core/player/sound-config';
import { driftCorrection } from '../src/core/rooms/rooms-pure';
import { parseSound } from '../src/core/sound-pure';
import { mayUseUsb, releasePhoneForCast, usbFileCaption, usbOnLocalOutput, usbSupported, usbSuspends, type UsbReport } from '../src/core/usb-sound-pure';

describe('bit-perfect USB', () => {
  const active = { reason: 'active', name: 'USB DAC', bits: 24, rate: 96_000 } satisfies UsbReport;
  const opts = { android: true, supported: true, enabled: true, converted: false, inRoom: false };

  test('defaults off and is only sent to Android', () => {
    expect(parseSound('{}').bitPerfectUsb).toBe(false);
    const on = parseSound('{"bitPerfectUsb":true}');
    expect(soundConfig(on, 'android').bitPerfectUsb).toBe(true);
    expect(soundConfig(on, 'web').bitPerfectUsb).toBe(false);
    expect(usbSupported('android', 33)).toBe(false);
    expect(usbSupported('android', 34)).toBe(true);
    expect(usbSupported('web', 34)).toBe(false);
  });

  test('only confirmed system output suspends sound processing', () => {
    expect(usbSuspends(active)).toBe(true);
    expect(usbSuspends({ reason: 'pending' })).toBe(false);
    expect(usbSuspends({ reason: 'format' })).toBe(false);
    expect(usbFileCaption({ ...opts, report: active })).toBe('Bit-perfect · 24-bit / 96 kHz to USB DAC');
    expect(usbFileCaption({ ...opts, converted: true, report: active })).toContain('original file');
    expect(usbFileCaption({ ...opts, inRoom: true, report: active })).toContain('listening together');
    expect(usbFileCaption({ ...opts, enabled: false, report: active })).toBeNull();
    expect(usbFileCaption({ ...opts, report: { reason: 'format' } })).toContain('exact PCM format');
  });

  test('prevents overlaps around potential direct output while allowing unsuitable formats', () => {
    const offered = [{ rate: 96_000, bits: 24, channels: 2 }];
    expect(mayUseUsb(offered, { sampleRate: 96_000, bitDepth: 24, channels: 2 }, false)).toBe(true);
    expect(mayUseUsb(offered, { sampleRate: 44_100 }, false)).toBe(false);
    expect(mayUseUsb(offered, {}, false)).toBe(true);
    expect(mayUseUsb(offered, {}, true)).toBe(false);
    expect(mayUseUsb([], {}, false)).toBe(false);
  });

  test('clears the phone mixer before Cast and renegotiates after returning', async () => {
    const user = parseSound('{"bitPerfectUsb":true}');
    const offered = [{ rate: 96_000, bits: 24, channels: 2 }];
    const track = { sampleRate: 96_000, bitDepth: 24, channels: 2 };
    let casting = false;
    let mixerHeld = true;
    let report: UsbReport | undefined = active;
    let phoneDestroyed = false;
    let finishClearing!: () => void;
    const pendingClear = new Promise<void>((resolve) => { finishClearing = resolve; });
    const handover = releasePhoneForCast(
      async () => { await pendingClear; mixerHeld = false; },
      () => { report = undefined; },
      () => { expect(mixerHeld).toBe(false); phoneDestroyed = true; },
    ).then(() => { casting = true; });

    expect(casting).toBe(false);
    expect(phoneDestroyed).toBe(false);
    finishClearing();
    await handover;
    expect(phoneDestroyed).toBe(true);
    expect(usbSuspends(report)).toBe(false);
    expect(usbFileCaption({ ...opts, casting, report: active })).toContain('paused while casting');
    expect(usbOnLocalOutput(true, user.bitPerfectUsb, false, casting)).toBe(false);

    casting = false;
    const local = { ...user, bitPerfectUsb: usbOnLocalOutput(true, user.bitPerfectUsb, false, casting) };
    expect(soundConfig(local, 'android').bitPerfectUsb).toBe(true);
    expect(mayUseUsb(offered, track, false)).toBe(true);
    expect(mayUseUsb([], track, false)).toBe(false);
  });

  test('room drift is corrected only by seeking when USB mode is selected', () => {
    expect(driftCorrection(250, true, true)).toEqual({ rate: 1, seek: true });
    expect(driftCorrection(250, false, true)).toEqual({ rate: 1, seek: false });
    expect(driftCorrection(10, true, true)).toEqual({ rate: 1, seek: false });
    expect(driftCorrection(250, true).rate).toBeGreaterThan(1);
  });
});
