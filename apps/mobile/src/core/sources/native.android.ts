import { requireOptionalNativeModule } from 'expo';

import type { NetFilesNative } from './native';

export const netFiles = requireOptionalNativeModule<NetFilesNative>('NetFiles');
