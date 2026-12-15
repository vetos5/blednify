import { create } from 'zustand';

import type { ServerKind } from '@/core/settings';

/**
 * The server tab the Server section is on, saved or not (null while that section isn't on screen). Sections below it that
 * word things per kind (the Wi-Fi quality note) follow what is selected at once instead of waiting for Save.
 */
export const draftKindStore = create<{ kind: ServerKind | null }>(() => ({ kind: null }));
