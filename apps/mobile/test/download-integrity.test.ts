// Which finished downloads still count as downloaded (core/download-integrity.ts).
import { describe, expect, test } from 'bun:test';

import { downloadFileProblem } from '../src/core/download-integrity';

describe('downloadFileProblem', () => {
  test('a file of the recorded size is fine', () => expect(downloadFileProblem({ onDisk: 5_479_375, recorded: 5_479_375, converted: false })).toBeNull());
  test('no file: missing', () => expect(downloadFileProblem({ onDisk: null, recorded: 5_479_375, converted: false })).toBe('missing'));
  test('a file truncated to 0 bytes by a crash is empty, original or converted', () => {
    expect(downloadFileProblem({ onDisk: 0, recorded: 5_479_375, converted: false })).toBe('empty');
    expect(downloadFileProblem({ onDisk: 0, recorded: 2_576_020, converted: true })).toBe('empty');
  });
  test('an original cut short is short; a longer one is left alone', () => {
    expect(downloadFileProblem({ onDisk: 1_000_000, recorded: 5_479_375, converted: false })).toBe('short');
    expect(downloadFileProblem({ onDisk: 5_479_400, recorded: 5_479_375, converted: false })).toBeNull();
  });
  test('a converted copy is only judged by being non-empty (its recorded size can be an estimate)', () =>
    expect(downloadFileProblem({ onDisk: 2_000_000, recorded: 2_576_020, converted: true })).toBeNull());
  test('no recorded size: any non-empty file passes', () => expect(downloadFileProblem({ onDisk: 10, recorded: 0, converted: false })).toBeNull());
});
