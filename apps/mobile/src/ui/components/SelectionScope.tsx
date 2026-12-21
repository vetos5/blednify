import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useId, type ReactNode } from 'react';

import type { AppTrack } from '@/core';

import { exitSelection, registerList, SelectionScopeContext, unregisterList } from '../selection';

/**
 * Wraps a screen's song list so its `TrackRow`s can be selected from (long-press, or "Select" in the song menu).
 * `tracks` are the songs as shown, in order (filtered, sorted): "Select all" and a shift-click range follow them, and
 * selected songs that leave them are dropped. `playlistId` is the user's own playlist the list is, when it is one
 * ("Remove from this playlist"). Leaving the screen (or the list) ends the selection.
 */
export function SelectionScope({ tracks, playlistId, children }: { tracks: readonly AppTrack[]; playlistId?: string; children: ReactNode }) {
  const scope = useId();
  useEffect(() => {
    registerList(scope, { tracks, playlistId });
  }, [scope, tracks, playlistId]);
  useEffect(() => () => unregisterList(scope), [scope]);
  // Blur: another screen opened on top, or the tab pager moved on.
  useFocusEffect(useCallback(() => () => exitSelection(scope), [scope]));
  return <SelectionScopeContext value={scope}>{children}</SelectionScopeContext>;
}
