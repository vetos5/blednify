import { expect, test } from 'bun:test';

import { downloadStem } from '../src/core/download-names';

test('ids the servers make keep their name, so files already on a phone are still found', () => {
  expect(downloadStem('0123456789abcdef')).toBe('0123456789abcdef'); // Blednify
  expect(downloadStem('f'.repeat(32))).toBe('f'.repeat(32)); // Jellyfin
  expect(downloadStem('Xk3vQ9mZpL2nR8tY5wB7cD')).toBe('Xk3vQ9mZpL2nR8tY5wB7cD'); // Navidrome
  expect(downloadStem('s-Q2hpbGRpc2ggR2FtYmlubyAtIEhlYXJ0YmVhdC5tNGE')).toBe('s-Q2hpbGRpc2ggR2FtYmlubyAtIEhlYXJ0YmVhdC5tNGE'); // Codetta, a short path
});

test('a Codetta id from a long path becomes a short hash name, the same one every time', () => {
  const long = `s-${'0L_QvtGI0LvQsNGP'.repeat(16)}`; // ~258 characters: Cyrillic path in base64url
  const stem = downloadStem(long);
  expect(stem).toMatch(/^x-[0-9a-f]{32}$/);
  expect(downloadStem(long)).toBe(stem);
  expect(downloadStem(`${long}x`)).not.toBe(stem);
  expect(`${stem}.part`.length).toBeLessThan(255);
});

test('an id with characters a file name should not carry is hashed too', () => {
  expect(downloadStem('a/b')).toMatch(/^x-[0-9a-f]{32}$/);
  expect(downloadStem('')).toMatch(/^x-[0-9a-f]{32}$/);
});
