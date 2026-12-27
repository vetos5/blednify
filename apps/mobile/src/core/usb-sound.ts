import { Platform } from 'react-native';
import { create, useStore } from 'zustand';

import { usbSupported, type UsbReport } from './usb-sound-pure';

export const hasUsbSound = usbSupported(Platform.OS, Platform.Version);
export const usbReportStore = create<{ report?: UsbReport }>(() => ({}));
export const useUsbReport = () => useStore(usbReportStore, (s) => s.report);

export function publishUsbReport(report?: UsbReport) {
  const previous = usbReportStore.getState().report;
  if (previous?.reason === report?.reason &&
    (report?.reason !== 'active' || (previous?.reason === 'active' &&
      previous.name === report.name && previous.rate === report.rate && previous.bits === report.bits))) return;
  usbReportStore.setState({ report });
}
