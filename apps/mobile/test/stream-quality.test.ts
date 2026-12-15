import { describe, expect, test } from 'bun:test';

import { audioQuality } from '../src/core/quality';
import { subsonicStreamUrl } from '../src/core/subsonic';
import {
  decodeServed,
  encodeServed,
  kbpsOf,
  netKindOf,
  parseQuality,
  parseServedHeader,
  pickStreamQuality,
  predictServed,
  servedFromAnswer,
} from '../src/core/stream-quality-pure';

const flac = { bitrate: 900, lossless: true, sizeBytes: 30_000_000, durationMs: 240_000, mimeType: 'audio/flac' };
const mp3 = (kbps: number) => ({ bitrate: kbps, lossless: false, sizeBytes: 4_000_000, durationMs: 240_000, mimeType: 'audio/mpeg' });

describe('which quality to ask for', () => {
  const prefs = { wifi: 'original', mobile: 'normal' } as const;

  test('Wi-Fi and wired use the Wi-Fi choice, mobile data its own', () => {
    expect(pickStreamQuality('wifi', prefs, false)).toBe('original');
    expect(pickStreamQuality('cellular', prefs, false)).toBe('normal');
    expect(netKindOf('WIFI')).toBe('wifi');
    expect(netKindOf('ETHERNET')).toBe('wifi');
    expect(netKindOf('CELLULAR')).toBe('cellular');
    expect(netKindOf('VPN')).toBe('unknown');
    expect(netKindOf(undefined)).toBe('unknown');
  });

  test('an unknown network is treated as metered: the lower of the two choices', () => {
    expect(pickStreamQuality('unknown', prefs, false)).toBe('normal');
    expect(pickStreamQuality('unknown', { wifi: 'low', mobile: 'high' }, false)).toBe('low');
  });

  test('the web app has one choice whatever the network says', () => {
    expect(pickStreamQuality('cellular', { wifi: 'low', mobile: 'original' }, true)).toBe('low');
  });

  test('steps map to kbps; original sends nothing', () => {
    expect(['original', 'high', 'normal', 'low'].map((q) => kbpsOf(q as never))).toEqual([null, 256, 160, 96]);
    expect(kbpsOf(undefined)).toBeNull();
    expect(parseQuality('low', 'original')).toBe('low');
    expect(parseQuality('bogus', 'normal')).toBe('normal');
  });
});

describe('stream URLs', () => {
  const auth = { user: 'demo', t: 'tok', s: 'salt' };
  test('Subsonic carries maxBitRate only for a capped quality', () => {
    expect(subsonicStreamUrl('https://nd', auth, 'a1')).not.toContain('maxBitRate');
    expect(subsonicStreamUrl('https://nd', auth, 'a1', null)).not.toContain('maxBitRate');
    expect(subsonicStreamUrl('https://nd', auth, 'a1', 160)).toMatch(/&maxBitRate=160$/);
  });
});

describe('Jellyfin downloads', () => {
  test('the Content-Type of the answer is what the copy is (audio/aac when converted, the original type when not)', () => {
    const song = { ...flac, mimeType: 'audio/flac' };
    expect(servedFromAnswer(song, 160, 'jellyfin', { contentType: 'audio/aac' })).toMatchObject({ format: 'AAC', kbps: 160 });
    // Left alone (a song already under the cap): same type as the file, nothing reduced.
    expect(servedFromAnswer({ ...mp3(128), mimeType: 'audio/mpeg' }, 160, 'jellyfin', { contentType: 'audio/mpeg' })).toBeNull();
  });
});

describe('what comes back', () => {
  test('Blednify converts lossless and lossy more than 15% above the target, and keeps the rest', () => {
    expect(predictServed(flac, 160, 'blednify')).toEqual({ format: 'AAC', kbps: 160 });
    expect(predictServed(mp3(320), 256, 'blednify')).toEqual({ format: 'AAC', kbps: 256 });
    expect(predictServed(mp3(256), 256, 'blednify')).toBeNull();
    expect(predictServed(mp3(128), 160, 'blednify')).toBeNull();
    expect(predictServed(flac, null, 'blednify')).toBeNull();
  });

  test('Subsonic converts above the cap, and only promises "at most"', () => {
    expect(predictServed(mp3(192), 160, 'subsonic')).toEqual({ format: null, kbps: 160, estimated: true });
    expect(predictServed(mp3(128), 160, 'subsonic')).toBeNull();
    expect(predictServed(flac, 96, 'subsonic')?.estimated).toBe(true);
  });

  test('Jellyfin converts to AAC above the cap (always AAC), and only promises "at most"', () => {
    expect(predictServed(flac, 160, 'jellyfin')).toEqual({ format: 'AAC', kbps: 160, estimated: true });
    expect(predictServed(mp3(320), 256, 'jellyfin')).toEqual({ format: 'AAC', kbps: 256, estimated: true });
    expect(predictServed(mp3(256), 256, 'jellyfin')).toBeNull();
    expect(predictServed(mp3(128), 160, 'jellyfin')).toBeNull();
    expect(predictServed(flac, null, 'jellyfin')).toBeNull();
  });

  test('the X-Stream-Quality header decides for a Blednify answer', () => {
    expect(parseServedHeader('aac-lc; kbps=160')).toEqual({ format: 'AAC', kbps: 160 });
    expect(parseServedHeader('original; kbps=320')).toBeNull();
    expect(parseServedHeader(null)).toBeUndefined();
    expect(parseServedHeader('text/html')).toBeUndefined();
    // the server's answer beats the prediction (e.g. ffmpeg was missing and it served the original)
    expect(servedFromAnswer(flac, 160, 'blednify', { quality: 'original; kbps=900', contentType: 'audio/flac' })).toBeNull();
    expect(servedFromAnswer(flac, 160, 'blednify', { quality: 'aac-lc; kbps=160', contentType: 'audio/mp4' })).toEqual({ format: 'AAC', kbps: 160 });
  });

  test('a Subsonic answer is read from its content type; otherwise the prediction stands', () => {
    expect(servedFromAnswer(flac, 160, 'subsonic', { contentType: 'audio/mpeg' })).toEqual({ format: 'MP3', kbps: 160, estimated: true });
    expect(servedFromAnswer(mp3(128), 160, 'subsonic', { contentType: 'audio/mpeg' })).toBeNull();
    expect(servedFromAnswer(mp3(192), 160, 'subsonic', null)).toEqual({ format: null, kbps: 160, estimated: true });
    expect(servedFromAnswer(flac, null, 'subsonic', { contentType: 'audio/mpeg' })).toBeNull();
  });

  test('a download records what it is, and reads it back', () => {
    const served = { format: 'AAC', kbps: 160 };
    expect(decodeServed(encodeServed(served))).toEqual(served);
    expect(decodeServed(encodeServed({ format: null, kbps: 96, estimated: true }))).toEqual({ format: null, kbps: 96, estimated: true });
    expect(encodeServed(null)).toBeNull();
    expect(decodeServed(null)).toBeNull();
    expect(decodeServed('not json')).toBeNull();
    expect(decodeServed('{"kbps":0}')).toBeNull();
  });
});

describe('the quality badge stays true', () => {
  test('the original file is judged as before', () => {
    const q = audioQuality({ ...flac, codec: 'FLAC' });
    expect(q).toMatchObject({ format: 'FLAC', kbps: 900, level: 'lossless' });
  });

  test('a reduced copy shows its own format and bitrate, not the original, and is not called a flaw', () => {
    const q = audioQuality({ ...flac, codec: 'FLAC' }, { format: 'AAC', kbps: 160 });
    expect(q).toMatchObject({ format: 'AAC', kbps: 160, estimated: false, level: 'reduced' });
    expect(audioQuality(mp3(320), { format: null, kbps: 160, estimated: true })).toMatchObject({ format: 'Transcoded', kbps: 160, estimated: true });
  });
});
