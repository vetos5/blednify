// Selecting several songs at once: the pure rules (ui/selection-pure.ts) and the selection store (ui/selection.ts).
import { beforeEach, describe, expect, test } from 'bun:test';

import type { AppTrack } from '../src/core/types';
import {
  addRange,
  allSelected,
  batchOutcome,
  NO_KEYS,
  planBatch,
  pruneKeys,
  selectedPositions,
  selectedTracks,
  toggleKey,
  uniqueKeys,
} from '../src/ui/selection-pure';
import {
  exitSelection,
  isSelecting,
  registerList,
  selectionStore,
  selectRangeTo,
  startSelection,
  toggleSelectAll,
  toggleSelection,
  unregisterList,
  currentSelection,
} from '../src/ui/selection';

const t = (key: string, over: Partial<AppTrack> = {}): AppTrack =>
  ({ key, id: key.slice(2), origin: key.startsWith('l:') ? 'local' : 'remote', title: key, localUri: null, ...over }) as AppTrack;
const keys = (...k: string[]) => new Set(k);
const order = ['r:a', 'r:b', 'r:c', 'r:d', 'r:e'];

describe('toggleKey / uniqueKeys', () => {
  test('toggling adds a key, and removes it again, without touching the original set', () => {
    const base = keys('r:a');
    const added = toggleKey(base, 'r:b');
    expect([...added]).toEqual(['r:a', 'r:b']);
    expect([...toggleKey(added, 'r:a')]).toEqual(['r:b']);
    expect([...base]).toEqual(['r:a']);
  });
  test('a song held twice is one key, in the order it first appears', () => {
    expect(uniqueKeys([t('r:a'), t('r:b'), t('r:a'), t('r:c')])).toEqual(['r:a', 'r:b', 'r:c']);
  });
});

describe('addRange (shift-click)', () => {
  test('selects everything between the anchor and the target, ends included, keeping what was selected', () => {
    expect([...addRange(keys('r:e'), order, 'r:b', 'r:d')].sort()).toEqual(['r:b', 'r:c', 'r:d', 'r:e']);
  });
  test('works upwards too', () => {
    expect([...addRange(NO_KEYS, order, 'r:d', 'r:b')].sort()).toEqual(['r:b', 'r:c', 'r:d']);
  });
  test('with no anchor, or one that left the list, it is just the target', () => {
    expect([...addRange(NO_KEYS, order, null, 'r:c')]).toEqual(['r:c']);
    expect([...addRange(NO_KEYS, order, 'r:gone', 'r:c')]).toEqual(['r:c']);
  });
  test('a target that is not in the list changes nothing', () => {
    expect([...addRange(keys('r:a'), order, 'r:a', 'r:zzz')]).toEqual(['r:a']);
  });
});

describe('allSelected', () => {
  test('true only when the list has songs and each is selected', () => {
    expect(allSelected(keys(...order), order)).toBe(true);
    expect(allSelected(keys('r:a', 'r:b'), order)).toBe(false);
    expect(allSelected(NO_KEYS, [])).toBe(false);
  });
});

describe('pruneKeys', () => {
  test('drops the keys of songs that are no longer in the list', () => {
    expect([...pruneKeys(keys('r:a', 'r:x', 'r:c'), order)].sort()).toEqual(['r:a', 'r:c']);
  });
  test('gives back the very same set when nothing vanished, so nothing re-renders', () => {
    const sel = keys('r:a', 'r:b');
    expect(pruneKeys(sel, order)).toBe(sel);
    expect(pruneKeys(NO_KEYS, order)).toBe(NO_KEYS);
  });
});

describe('selectedTracks / selectedPositions', () => {
  const list = [t('r:a'), t('r:b'), t('r:a'), t('r:c')];
  test('the selected songs come in list order, once each', () => {
    expect(selectedTracks(list, keys('r:c', 'r:a')).map((x) => x.key)).toEqual(['r:a', 'r:c']);
  });
  test('positions include every row of a song held twice', () => {
    expect(selectedPositions(list, keys('r:a', 'r:c'))).toEqual([0, 2, 3]);
  });
});

describe('planBatch', () => {
  const remote = t('r:1');
  const remote2 = t('r:2');
  const local = t('l:1', { localUri: 'file:///x' });
  const ctx = (over: Partial<Parameters<typeof planBatch>[1]> = {}) => ({
    liked: () => false,
    downloaded: () => false,
    fileStorage: true,
    admin: false,
    ...over,
  });

  test('nothing liked: like them all', () => {
    const p = planBatch([remote, remote2], ctx());
    expect(p.like).toBe('like');
    expect(p.likeTargets.map((x) => x.key)).toEqual(['r:1', 'r:2']);
  });
  test('some liked: like the rest', () => {
    const p = planBatch([remote, remote2], ctx({ liked: (k) => k === 'r:1' }));
    expect(p.like).toBe('like');
    expect(p.likeTargets.map((x) => x.key)).toEqual(['r:2']);
  });
  test('all liked: unlike them all', () => {
    const p = planBatch([remote, remote2], ctx({ liked: () => true }));
    expect(p.like).toBe('unlike');
    expect(p.likeTargets).toHaveLength(2);
  });
  test('no songs: no like action', () => {
    expect(planBatch([], ctx()).like).toBeNull();
  });
  test('download applies to remote songs not downloaded yet, remove-download to the downloaded ones', () => {
    const p = planBatch([remote, remote2, local], ctx({ downloaded: (k) => k === 'r:2' }));
    expect(p.download.map((x) => x.key)).toEqual(['r:1']);
    expect(p.removeDownload.map((x) => x.key)).toEqual(['r:2']);
  });
  test('without file storage (the web app) there are no download actions', () => {
    const p = planBatch([remote], ctx({ fileStorage: false }));
    expect(p.download).toEqual([]);
    expect(p.removeDownload).toEqual([]);
  });
  test('delete from device is for the phone’s own songs only', () => {
    expect(planBatch([remote, local], ctx()).deleteLocal.map((x) => x.key)).toEqual(['l:1']);
    expect(planBatch([remote], ctx()).deleteLocal).toEqual([]);
  });
  test('upload and delete from server are admin-only, for local and remote songs respectively', () => {
    const user = planBatch([remote, local], ctx());
    expect(user.upload).toEqual([]);
    expect(user.deleteServer).toEqual([]);
    const admin = planBatch([remote, local], ctx({ admin: true }));
    expect(admin.upload.map((x) => x.key)).toEqual(['l:1']);
    expect(admin.deleteServer.map((x) => x.key)).toEqual(['r:1']);
  });
});

describe('batchOutcome', () => {
  test('says what was done when every step ran', () => {
    expect(batchOutcome(3, 3, 'Deleted 3 songs')).toEqual({ text: 'Deleted 3 songs', ok: true });
  });
  test('says how far it got when a step failed, or that nothing changed', () => {
    expect(batchOutcome(1, 3, 'x')).toEqual({ text: 'Stopped after 1 of 3', ok: false });
    expect(batchOutcome(0, 3, 'x')).toEqual({ text: 'Nothing was changed', ok: false });
  });
});

describe('the selection store', () => {
  const list = [t('r:a'), t('r:b'), t('r:c'), t('r:d')];
  beforeEach(() => {
    exitSelection();
    unregisterList('songs');
    unregisterList('other');
    registerList('songs', { tracks: list });
  });
  const selected = () => [...selectionStore.getState().keys].sort();

  test('starting selects that song and enters selection mode for that list only', () => {
    expect(isSelecting()).toBe(false);
    startSelection('songs', 'r:b');
    expect(isSelecting()).toBe(true);
    expect(selectionStore.getState().scope).toBe('songs');
    expect(selected()).toEqual(['r:b']);
    expect(selectionStore.getState().total).toBe(4);
  });
  test('toggling adds and removes; toggling the last one off stays in selection mode with 0 selected', () => {
    startSelection('songs', 'r:a');
    toggleSelection('songs', 'r:c');
    expect(selected()).toEqual(['r:a', 'r:c']);
    toggleSelection('songs', 'r:a');
    toggleSelection('songs', 'r:c');
    expect(selected()).toEqual([]);
    expect(isSelecting()).toBe(true);
  });
  test('a toggle for another list is ignored', () => {
    startSelection('songs', 'r:a');
    toggleSelection('other', 'r:b');
    expect(selected()).toEqual(['r:a']);
  });
  test('starting in another list replaces the selection', () => {
    registerList('other', { tracks: [t('r:z')] });
    startSelection('songs', 'r:a');
    startSelection('other', 'r:z');
    expect(selectionStore.getState().scope).toBe('other');
    expect(selected()).toEqual(['r:z']);
  });
  test('shift-click selects from the last clicked song, and extends from the same anchor', () => {
    startSelection('songs', 'r:a');
    selectRangeTo('songs', 'r:c');
    expect(selected()).toEqual(['r:a', 'r:b', 'r:c']);
    selectRangeTo('songs', 'r:d');
    expect(selected()).toEqual(['r:a', 'r:b', 'r:c', 'r:d']);
  });
  test('select all, then deselect all', () => {
    startSelection('songs', 'r:a');
    toggleSelectAll();
    expect(selected()).toEqual(['r:a', 'r:b', 'r:c', 'r:d']);
    toggleSelectAll();
    expect(selected()).toEqual([]);
    expect(isSelecting()).toBe(true);
  });
  test('select all follows the list as shown (filtered), not the whole library', () => {
    registerList('songs', { tracks: [list[1]!, list[2]!] });
    startSelection('songs', 'r:b');
    toggleSelectAll();
    expect(selected()).toEqual(['r:b', 'r:c']);
  });
  test('songs that vanish from the list drop out of the selection; the rest stay', () => {
    startSelection('songs', 'r:a');
    toggleSelection('songs', 'r:b');
    registerList('songs', { tracks: [list[1]!, list[2]!, list[3]!] });
    expect(selected()).toEqual(['r:b']);
    expect(selectionStore.getState().total).toBe(3);
  });
  test('a list that empties ends the selection', () => {
    startSelection('songs', 'r:a');
    registerList('songs', { tracks: [] });
    expect(isSelecting()).toBe(false);
  });
  test('leaving or removing the list ends only its own selection', () => {
    startSelection('songs', 'r:a');
    exitSelection('other');
    expect(isSelecting()).toBe(true);
    unregisterList('songs');
    expect(isSelecting()).toBe(false);
  });
  test('the selected songs come in list order with the playlist they belong to', () => {
    registerList('songs', { tracks: list, playlistId: 'p1' });
    startSelection('songs', 'r:c');
    toggleSelection('songs', 'r:a');
    const sel = currentSelection();
    expect(sel?.tracks.map((x) => x.key)).toEqual(['r:a', 'r:c']);
    expect(sel?.list.playlistId).toBe('p1');
  });
});
