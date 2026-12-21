import { createContext } from 'react';
import { create, useStore } from 'zustand';

import type { AppTrack } from '@/core';

import { addRange, allSelected, NO_KEYS, pruneKeys, selectedTracks, toggleKey, uniqueKeys, type Keys } from './selection-pure';

/**
 * Selecting several songs at once. One selection exists at a time and belongs to one list (its `scope`: a screen's song
 * list, see components/SelectionScope.tsx). Rows read it through `useRowSelection`, a primitive per row, so toggling a
 * song re-renders that row and no other; the bars read the count.
 */
type SelectionState = {
  /** The list being selected from; null when not selecting. */
  scope: string | null;
  keys: Keys;
  /** Where a shift-click range starts: the song last clicked. */
  anchor: string | null;
  /** How many different songs the list has (what "Select all" selects), so the bars needn't read the list. */
  total: number;
};

export const selectionStore = create<SelectionState>(() => ({ scope: null, keys: NO_KEYS, anchor: null, total: 0 }));

/** What a screen registers about its list: the songs as shown (filtered, sorted), and the user's playlist they come from. */
export type SelectableList = { tracks: readonly AppTrack[]; playlistId?: string };

const lists = new Map<string, SelectableList>();

/** The scope of the list a row belongs to; null for a row in a list that can't be selected from. */
export const SelectionScopeContext = createContext<string | null>(null);

/** 0: not selecting, 1: selecting and this song is not selected, 2: selected. */
export function useRowSelection(scope: string | null, key: string): 0 | 1 | 2 {
  return useStore(selectionStore, (s) => (scope === null || s.scope !== scope ? 0 : s.keys.has(key) ? 2 : 1));
}

/** True while a selection is open (anywhere): the bottom chrome gives way to the action bar. */
export function useIsSelecting(): boolean {
  return useStore(selectionStore, (s) => s.scope !== null);
}

export function useSelectionCount(): number {
  return useStore(selectionStore, (s) => s.keys.size);
}

/** Every song of the list is selected. */
export function useAllSelected(): boolean {
  return useStore(selectionStore, (s) => s.total > 0 && s.keys.size === s.total);
}

export function isSelecting(): boolean {
  return selectionStore.getState().scope !== null;
}

function orderOf(scope: string): string[] {
  return uniqueKeys(lists.get(scope)?.tracks ?? []);
}

/** A screen's list changed (or mounted): remember it, and drop selected songs that are no longer in it. */
export function registerList(scope: string, list: SelectableList) {
  lists.set(scope, list);
  const s = selectionStore.getState();
  if (s.scope !== scope) return;
  const order = uniqueKeys(list.tracks);
  // Nothing left to select from: there is nothing to be in selection mode for.
  if (!order.length) return exitSelection(scope);
  const keys = pruneKeys(s.keys, order);
  if (keys !== s.keys || s.total !== order.length) {
    selectionStore.setState({ keys, total: order.length, anchor: s.anchor !== null && keys.has(s.anchor) ? s.anchor : null });
  }
}

export function unregisterList(scope: string) {
  lists.delete(scope);
  exitSelection(scope);
}

/** Enters selection mode on `scope` with `key` selected (a long-press, or "Select"); adds to the open selection of that list. */
export function startSelection(scope: string, key: string) {
  const s = selectionStore.getState();
  const same = s.scope === scope;
  selectionStore.setState({
    scope,
    keys: same ? new Set(s.keys).add(key) : new Set([key]),
    anchor: key,
    total: orderOf(scope).length,
  });
}

export function toggleSelection(scope: string, key: string) {
  const s = selectionStore.getState();
  if (s.scope !== scope) return;
  selectionStore.setState({ keys: toggleKey(s.keys, key), anchor: key });
}

/** Shift-click: selects from the last clicked song to `key`. */
export function selectRangeTo(scope: string, key: string) {
  const s = selectionStore.getState();
  if (s.scope !== scope) return startSelection(scope, key);
  // The anchor stays, so the next shift-click extends from the same song.
  selectionStore.setState({ keys: addRange(s.keys, orderOf(scope), s.anchor, key) });
}

/** "Select all" / "Deselect all". */
export function toggleSelectAll() {
  const s = selectionStore.getState();
  if (s.scope === null) return;
  const order = orderOf(s.scope);
  selectionStore.setState({ keys: allSelected(s.keys, order) ? NO_KEYS : new Set(order), anchor: null });
}

/** Leaves selection mode: always, or only when `scope` is the list being selected from. */
export function exitSelection(scope?: string) {
  const s = selectionStore.getState();
  if (s.scope === null || (scope !== undefined && s.scope !== scope)) return;
  selectionStore.setState({ scope: null, keys: NO_KEYS, anchor: null, total: 0 });
}

/** The selected songs in the order of their list, once each, with where they came from. */
export function currentSelection(): { scope: string; tracks: AppTrack[]; list: SelectableList } | null {
  const { scope, keys } = selectionStore.getState();
  const list = scope === null ? undefined : lists.get(scope);
  if (scope === null || !list) return null;
  return { scope, tracks: selectedTracks(list.tracks, keys), list };
}
