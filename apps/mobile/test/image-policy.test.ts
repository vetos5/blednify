// Which cover goes through which expo-image cache (ui/components/image-policy.ts).
import { describe, expect, test } from 'bun:test';

import { coverCachePolicy, ROW_THUMB_MAX_SIZE, ROW_THUMB_POLICY } from '../src/ui/components/image-policy';

describe('coverCachePolicy', () => {
  test('the default build keeps every cover in the memory cache, as before', () => {
    expect(ROW_THUMB_POLICY).toBe('memory-disk');
    for (const size of [undefined, 40, 56, 64, 112, 300]) expect(coverCachePolicy(size)).toBe('memory-disk');
  });

  test('with row thumbnails set to disk only small, sized covers change', () => {
    expect(coverCachePolicy(40, 'disk')).toBe('disk');
    expect(coverCachePolicy(ROW_THUMB_MAX_SIZE, 'disk')).toBe('disk');
    expect(coverCachePolicy(ROW_THUMB_MAX_SIZE + 1, 'disk')).toBe('memory-disk'); // cards, the player
    expect(coverCachePolicy(undefined, 'disk')).toBe('memory-disk'); // a fill-the-cell cover is a card
  });
});
