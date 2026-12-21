// Which device the web app runs on (ui/platform-pure.ts), and the ?platform= test override.
import { describe, expect, test } from 'bun:test';

import { detectPlatform, parsePlatform, resolveOverride, resolvePlatform } from '../src/ui/platform-pure';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';
const IPAD_OLD = 'Mozilla/5.0 (iPad; CPU OS 12_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/12.1 Mobile/15E148 Safari/604.1';
const IPADOS = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';
const MAC = IPADOS;
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

describe('detectPlatform', () => {
  test('iPhone and older iPads say so in their user agent', () => {
    expect(detectPlatform(IPHONE, 5)).toBe('ios');
    expect(detectPlatform(IPAD_OLD, 5)).toBe('ios');
    expect(detectPlatform('Mozilla/5.0 (iPod touch; CPU iPhone OS 15_0 like Mac OS X)', 5)).toBe('ios');
  });
  test('iPadOS poses as a Mac: touch points tell it from a real Mac', () => {
    expect(detectPlatform(IPADOS, 5)).toBe('ios');
    expect(detectPlatform(MAC, 0)).toBe('desktop');
    expect(detectPlatform(MAC, 1)).toBe('desktop');
  });
  test('Android and everything else', () => {
    expect(detectPlatform(ANDROID, 5)).toBe('android');
    expect(detectPlatform(WINDOWS, 0)).toBe('desktop');
    expect(detectPlatform('', 0)).toBe('desktop');
  });
});

describe('parsePlatform', () => {
  test('accepts the three names only', () => {
    expect(parsePlatform('ios')).toBe('ios');
    expect(parsePlatform('android')).toBe('android');
    expect(parsePlatform('desktop')).toBe('desktop');
    expect(parsePlatform('auto')).toBeNull();
    expect(parsePlatform('iOS')).toBeNull();
    expect(parsePlatform('')).toBeNull();
    expect(parsePlatform(null)).toBeNull();
    expect(parsePlatform(undefined)).toBeNull();
  });
});

describe('resolveOverride', () => {
  test('a query value forces the platform and is kept', () => {
    expect(resolveOverride('?platform=ios', null)).toEqual({ platform: 'ios', store: 'ios' });
    expect(resolveOverride('?a=1&platform=android', 'ios')).toEqual({ platform: 'android', store: 'android' });
  });
  test('without a query the kept value applies, and is not rewritten', () => {
    expect(resolveOverride('', 'desktop')).toEqual({ platform: 'desktop', store: null });
    expect(resolveOverride('?x=1', 'ios')).toEqual({ platform: 'ios', store: null });
  });
  test('auto clears the kept value and falls back to detection', () => {
    expect(resolveOverride('?platform=auto', 'ios')).toEqual({ platform: null, store: 'clear' });
  });
  test('junk is ignored, a junk kept value too', () => {
    expect(resolveOverride('?platform=windows', null)).toEqual({ platform: null, store: null });
    expect(resolveOverride('', 'banana')).toEqual({ platform: null, store: null });
  });
});

describe('resolvePlatform', () => {
  test('the override beats detection; detection fills in otherwise', () => {
    expect(resolvePlatform({ userAgent: WINDOWS, maxTouchPoints: 0, search: '?platform=ios', stored: null }).platform).toBe('ios');
    expect(resolvePlatform({ userAgent: IPHONE, maxTouchPoints: 5, search: '', stored: null })).toEqual({ platform: 'ios', store: null });
    expect(resolvePlatform({ userAgent: IPHONE, maxTouchPoints: 5, search: '?platform=auto', stored: 'android' })).toEqual({ platform: 'ios', store: 'clear' });
    expect(resolvePlatform({ userAgent: ANDROID, maxTouchPoints: 5, search: '', stored: 'ios' }).platform).toBe('ios');
  });
});
