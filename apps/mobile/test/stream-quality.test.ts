import { describe, expect, test } from 'bun:test';

import { audioBadge, audioQuality, playbackFormat } from '../src/core/quality';
import { jellyfinStreamUrl } from '../src/core/jellyfin-pure';
import { subsonicStreamUrl } from '../src/core/subsonic';
import {
  askedKbpsOf,
  canSeekByOffset,
  canSeekServed,
  compatibilityQuality,
  decodeServed,
  downloadKbps,
  defaultMobileQuality,
  encodeServed,
  kbpsOf,
  netKindOf,
  parseQuality,
  parseServedHeader,
  pickStreamQuality,
  predictServed,
  seekBlockedOnConverted,
  seekRelayItem,
  servedFromAnswer,
  sessionClockIsSong,
  sessionPosition,
  skipAheadNote,
  servedSampleRate,
  streamStartMs,
  uriKbps,
  uriOffsetMs,
  withTimeOffset,
} from '../src/core/stream-quality-pure';

const flac = { bitrate: 900, lossless: true, sizeBytes: 30_000_000, durationMs: 240_000, mimeType: 'audio/flac' };
const mp3 = (kbps: number) => ({ bitrate: kbps, lossless: false, sizeBytes: 4_000_000, durationMs: 240_000, mimeType: 'audio/mpeg' });

describe('what a stream URL asked for, and the sample rate of a converted copy', () => {
  test('uriKbps reads every server\'s form; none = the original', () => {
    expect(uriKbps('http://s/api/tracks/x/stream?kbps=160')).toBe(160);
    expect(uriKbps('http://s/rest/stream?id=1&maxBitRate=96')).toBe(96);
    expect(uriKbps('http://s/Audio/1/universal?x=1&maxStreamingBitrate=256000')).toBe(256);
    expect(uriKbps('http://s/Audio/1/main.m3u8?audioBitRate=160000&maxStreamingBitrate=160000')).toBe(160);
    expect(uriKbps('http://s/api/tracks/x/stream')).toBeNull();
    expect(uriKbps('file:///data/x.flac')).toBeNull();
  });

  test('the Blednify server resamples above 48 kHz; for the others the rate of a converted copy is not known', () => {
    expect(servedSampleRate(96_000, 'blednify')).toBe(48_000);
    expect(servedSampleRate(44_100, 'blednify')).toBe(44_100);
    expect(servedSampleRate(44_100, 'jellyfin')).toBeNull();
    expect(servedSampleRate(44_100, 'subsonic')).toBeNull();
  });
});

describe('downloads', () => {
  test('are made at the Download quality, on every server', () => {
    expect(downloadKbps('normal')).toBe(160);
    expect(downloadKbps('low')).toBe(96);
    expect(downloadKbps('original')).toBeNull();
    expect(downloadKbps(undefined)).toBeNull();
  });

  test('from Navidrome and Jellyfin a converted download is asked for as MP3; a stream keeps the server\'s own choice', () => {
    const auth = { user: 'u', t: 't', s: 's' };
    expect(subsonicStreamUrl('https://n', auth, 'x', 160, true)).toEndWith('&maxBitRate=160&format=mp3');
    expect(subsonicStreamUrl('https://n', auth, 'x', 160)).not.toContain('format=');
    expect(subsonicStreamUrl('https://n', auth, 'x', null, true)).not.toContain('format='); // the original file
    const jf = { user: 'u', token: 'k', userId: 'u1', deviceId: 'd1' };
    expect(jellyfinStreamUrl('https://j', jf, 'x', 96, true)).toContain('&maxStreamingBitrate=96000&audioCodec=mp3&transcodingContainer=mp3&transcodingProtocol=http');
    expect(jellyfinStreamUrl('https://j', jf, 'x', 96)).toContain('&audioCodec=aac&transcodingContainer=aac');
    expect(jellyfinStreamUrl('https://j', jf, 'x', null, true)).not.toContain('audioCodec');
  });

  test('what a converted MP3 download is called follows the answer\'s type, not the prediction', () => {
    const t = { ...flac, mimeType: 'audio/flac' };
    expect(servedFromAnswer(t, 160, 'jellyfin', { contentType: 'audio/mpeg' })).toEqual({ format: 'MP3', kbps: 160, estimated: true });
    expect(servedFromAnswer(t, 160, 'subsonic', { contentType: 'audio/mpeg' })).toEqual({ format: 'MP3', kbps: 160, estimated: true });
  });
});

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

describe('seeking and the defaults per server kind', () => {
  test('mobile data defaults to Normal on a Blednify server (its converted files are cached and seek) and Original elsewhere', () => {
    expect(defaultMobileQuality('blednify')).toBe('normal');
    expect(defaultMobileQuality('subsonic')).toBe('original'); // not known to start a converted stream at a place (yet)
    expect(defaultMobileQuality('jellyfin')).toBe('original');
  });

  test('a Subsonic server that starts a converted stream at a second (Navidrome, Codetta) defaults to Normal; Jellyfin and other servers stay on Original', () => {
    expect(defaultMobileQuality('subsonic', true)).toBe('normal');
    expect(defaultMobileQuality('subsonic', false)).toBe('original');
    expect(defaultMobileQuality('jellyfin', true)).toBe('original'); // `byOffset` only describes a Subsonic server
    expect(defaultMobileQuality('blednify', true)).toBe('normal');
  });

  test('only a converted Navidrome / Jellyfin stream is unseekable', () => {
    expect(canSeekServed('blednify', { format: 'AAC', kbps: 160 })).toBe(true);
    expect(canSeekServed('jellyfin', null)).toBe(true);
    expect(canSeekServed('jellyfin', { format: 'AAC', kbps: 160, estimated: true })).toBe(false);
    expect(canSeekServed('subsonic', { format: null, kbps: 160, estimated: true })).toBe(false);
  });

  test('the asked rate is read from the stream URL', () => {
    expect(askedKbpsOf(subsonicStreamUrl('https://n', { user: 'u', t: 't', s: 's' }, 'x', 160))).toBe(160);
    expect(askedKbpsOf('https://j/Audio/x/universal?ApiKey=k&maxStreamingBitrate=96000&audioCodec=aac')).toBe(96);
    expect(askedKbpsOf('https://n/rest/stream.view?id=x')).toBeNull();
    expect(askedKbpsOf('https://b/api/tracks/x/stream?kbps=160')).toBeNull();
    expect(askedKbpsOf('file:///music/x.flac')).toBeNull();
  });

  test('the seek is blocked when the server will convert, and only then', () => {
    const jf = 'https://j/Audio/x/universal?maxStreamingBitrate=160000&audioCodec=aac';
    expect(seekBlockedOnConverted(jf, flac, 'jellyfin')).toBe(true);
    expect(seekBlockedOnConverted(jf, mp3(320), 'jellyfin')).toBe(true);
    expect(seekBlockedOnConverted(jf, mp3(128), 'jellyfin')).toBe(false); // already below the cap: direct streamed
    expect(seekBlockedOnConverted('https://j/Audio/x/universal?container=mp3', flac, 'jellyfin')).toBe(false); // Original
    expect(seekBlockedOnConverted('https://b/api/tracks/x/stream?kbps=160', flac, 'blednify')).toBe(false);
    expect(seekBlockedOnConverted('file:///music/x.flac', flac, 'jellyfin')).toBe(false); // a download
    expect(seekBlockedOnConverted(undefined, flac, 'jellyfin')).toBe(false);
  });
});

describe('starting a converted Navidrome stream at the place (timeOffset)', () => {
  const nd = subsonicStreamUrl('https://n', { user: 'u', t: 't', s: 's' }, 'x', 160);

  test('timeOffset is added once, replaced on the next seek and dropped at 0', () => {
    const at = withTimeOffset(nd, 125.9);
    expect(at.endsWith('&maxBitRate=160&timeOffset=125')).toBe(true);
    expect(uriOffsetMs(at)).toBe(125_000);
    expect(withTimeOffset(at, 40)).toBe(withTimeOffset(nd, 40));
    expect(withTimeOffset(at, 0)).toBe(nd);
    expect(uriOffsetMs(nd)).toBe(0);
    // in the middle of the query too
    expect(withTimeOffset('https://n/rest/stream.view?id=x&timeOffset=9&maxBitRate=96', 5)).toBe('https://n/rest/stream.view?id=x&maxBitRate=96&timeOffset=5');
  });

  test('only a server known to start anywhere (Navidrome, or one listing transcodeOffset), on a Subsonic stream URL, can start anywhere', () => {
    expect(canSeekByOffset('subsonic', true, nd)).toBe(true);
    expect(canSeekByOffset('subsonic', false, nd)).toBe(false); // another Subsonic server, or not known yet
    expect(canSeekByOffset('jellyfin', true, nd)).toBe(false);
    expect(canSeekByOffset('blednify', true, nd)).toBe(false);
    expect(canSeekByOffset('subsonic', true, 'https://j/Audio/x/universal?maxStreamingBitrate=96000')).toBe(false);
  });

  test('a (re)load heading for a place starts the stream there only when it is converted, past the first second, and the server can', () => {
    expect(streamStartMs(120_400, nd, flac, 'subsonic', true)).toBe(120_000);
    expect(streamStartMs(1_000, nd, flac, 'subsonic', true)).toBe(0); // a restart is a fresh request
    expect(streamStartMs(120_000, nd, flac, 'subsonic', false)).toBe(0); // unknown server: the guard stays
    expect(streamStartMs(120_000, nd, mp3(128), 'subsonic', true)).toBe(0); // below the cap: served as it is, seeks natively
    expect(streamStartMs(120_000, subsonicStreamUrl('https://n', { user: 'u', t: 't', s: 's' }, 'x', null), flac, 'subsonic', true)).toBe(0); // Original
    expect(streamStartMs(120_000, 'https://j/Audio/x/universal?maxStreamingBitrate=160000&audioCodec=aac', flac, 'jellyfin', true)).toBe(0);
  });

  test('what native is told about a song: its length and where the stream starts only when JS can reload it at a place', () => {
    const at = withTimeOffset(nd, 125);
    expect(seekRelayItem(nd, flac, 'subsonic', true)).toEqual({ uri: nd, durationMs: 240_000, offsetMs: 0 });
    expect(seekRelayItem(at, flac, 'subsonic', true)).toEqual({ uri: at, durationMs: 240_000, offsetMs: 125_000 });
    // Converted but not startable (another Subsonic server, no length): relayed so the seek isn't applied, no seek bar.
    expect(seekRelayItem(nd, flac, 'subsonic', false)).toEqual({ uri: nd, durationMs: 0, offsetMs: 0 });
    expect(seekRelayItem(at, flac, 'subsonic', false)).toEqual({ uri: at, durationMs: 0, offsetMs: 0 });
    expect(seekRelayItem(nd, { ...flac, durationMs: 0 }, 'subsonic', true)).toEqual({ uri: nd, durationMs: 0, offsetMs: 0 });
    // ExoPlayer seeks these itself: not relayed.
    expect(seekRelayItem(subsonicStreamUrl('https://n', { user: 'u', t: 't', s: 's' }, 'x', null), flac, 'subsonic', true)).toBeNull();
    expect(seekRelayItem(nd, mp3(128), 'subsonic', true)).toBeNull();
    expect(seekRelayItem('file:///music/x.flac', flac, 'subsonic', true)).toBeNull();
    expect(seekRelayItem('https://b/api/tracks/x/stream?kbps=160', flac, 'blednify', false)).toBeNull();
  });
});

describe('the note under the streaming-quality rows', () => {
  test('Navidrome starts a converted song at the second, so it says nothing; a server that did not say it is Navidrome keeps the warning', () => {
    expect(skipAheadNote('subsonic', true, 'navidrome')).toBe('');
    expect(skipAheadNote('subsonic', false, 'navidrome')).toBe('');
    expect(skipAheadNote('subsonic', true, undefined)).toBe(''); // no Subsonic login saved: nothing known about the server
    expect(skipAheadNote('subsonic', true, 'gonic')).toContain("can't skip ahead in a converted song");
    expect(skipAheadNote('subsonic', true, '')).toContain("can't skip ahead in a converted song"); // ping answered without a type: the guard stays
    expect(skipAheadNote('subsonic', true, null)).toBe(''); // not asked yet (right after Save): it may well be Navidrome, so no sentence
  });

  test('a server that lists transcodeOffset (Codetta) says nothing either; one that answered without it keeps the warning', () => {
    expect(skipAheadNote('subsonic', true, 'codetta', true)).toBe('');
    expect(skipAheadNote('subsonic', false, 'codetta', true)).toBe('');
    expect(skipAheadNote('subsonic', true, '', true)).toBe(''); // no type, but it lists the extension
    expect(skipAheadNote('subsonic', true, 'codetta', false)).toContain("can't skip ahead in a converted song");
    expect(skipAheadNote('subsonic', true, 'gonic')).toContain("can't skip ahead in a converted song"); // byOffset defaults to false
  });

  test('Jellyfin: HLS on Android seeks, elsewhere the converted stream can\'t be skipped; Blednify seeks natively', () => {
    expect(skipAheadNote('jellyfin', true, undefined)).toBe('');
    expect(skipAheadNote('jellyfin', false, undefined)).toContain("can't skip ahead in a converted song");
    expect(skipAheadNote('blednify', false, undefined)).toBe('');
  });

  test('says "song", never "track"', () => {
    for (const note of [skipAheadNote('jellyfin', false, undefined), skipAheadNote('subsonic', true, 'gonic')]) expect(note).not.toContain('track');
  });
});

describe('the browser media session after a reload at an offset (web)', () => {
  const song = { uri: 'u', durationMs: 240_000, offsetMs: 125_000 };

  test('a stream started part-way shows the song\'s length and clock: the stream start plus the element\'s time', () => {
    // The element knows nothing of the song: its clock starts at 0 where the stream starts, its length is unknown (chunked).
    expect(sessionPosition({ currentTime: 12.5, duration: Infinity }, song)).toEqual({ duration: 240, position: 137.5 });
    expect(sessionPosition({ currentTime: 0, duration: NaN }, song)).toEqual({ duration: 240, position: 125 });
  });

  test('a stream from the start shows the song\'s clock too, and never past its length', () => {
    expect(sessionPosition({ currentTime: 30, duration: Infinity }, { ...song, offsetMs: 0 })).toEqual({ duration: 240, position: 30 });
    expect(sessionPosition({ currentTime: 200, duration: 100 }, song)).toEqual({ duration: 240, position: 240 });
  });

  test('without a relay entry (the element seeks the stream itself) the element\'s own clock, as before', () => {
    expect(sessionPosition({ currentTime: 30, duration: 200 }, undefined)).toEqual({ duration: 200, position: 30 });
    expect(sessionPosition({ currentTime: 300, duration: 200 }, undefined)).toEqual({ duration: 200, position: 200 });
    expect(sessionPosition({ currentTime: 30, duration: Infinity }, undefined)).toBeNull();
    // An entry without a length (a server that can't start part-way) is no entry for the clock.
    expect(sessionPosition({ currentTime: 30, duration: 200 }, { uri: 'u', durationMs: 0, offsetMs: 0 })).toEqual({ duration: 200, position: 30 });
  });

  test('a seek from the session is a place in the song only when its clock is the song\'s', () => {
    expect(sessionClockIsSong(song)).toBe(true);
    expect(sessionClockIsSong({ uri: 'u', durationMs: 0, offsetMs: 0 })).toBe(false);
    expect(sessionClockIsSong(undefined)).toBe(false);
  });

  test('the entry comes from the same place as Android\'s: an offset URL of a converted Navidrome song', () => {
    const nd = 'https://nav.example.com/rest/stream.view?id=abc&u=demo&t=x&s=y&v=1.16.1&c=Blednify&maxBitRate=96&timeOffset=125';
    const flac = { durationMs: 240_000, sizeBytes: 30_000_000, bitrate: 900, lossless: true };
    const item = seekRelayItem(nd, flac, 'subsonic', true)!;
    expect(sessionPosition({ currentTime: 5, duration: Infinity }, item)).toEqual({ duration: 240, position: 130 });
  });
});

describe('Dolby compatibility', () => {
  const caps = { ac3: false, eac3: false, eac3Joc: false, ac4: false, truehd: false, spatializer: { available: false, enabled: false } };
  const source = { ...mp3(128), mimeType: 'audio/mp4', codec: 'E-AC-3', immersive: 'atmos' as const };

  test('uses High even from Original or Low, preserving the original when the core decoder is available', () => {
    expect(compatibilityQuality(null, source, caps)).toEqual({ kbps: 256, convert: true });
    expect(compatibilityQuality(96, source, caps)).toEqual({ kbps: 256, convert: true });
    expect(compatibilityQuality(null, source, { ...caps, eac3: true })).toEqual({ kbps: null, convert: false });
    expect(compatibilityQuality(null, source, { ...caps, eac3Joc: true })).toEqual({ kbps: null, convert: false });
    expect(compatibilityQuality(null, mp3(128), caps)).toEqual({ kbps: null, convert: false });
    expect(compatibilityQuality(null, source, null)).toEqual({ kbps: null, convert: false });
    expect(compatibilityQuality(160, { ...source, codec: null, mimeType: 'audio/ac4' }, caps).convert).toBe(true);
  });

  test('models conversion below the bitrate threshold and sends a compatible format to other servers', () => {
    expect(predictServed(source, 256, 'blednify', true)).toEqual({ format: 'AAC', kbps: 256 });
    expect(predictServed({ ...source, channels: 6 }, 256, 'blednify')).toEqual({ format: 'AAC', kbps: 256 });
    const jf = { base: 'https://j', token: 't', userId: 'u', deviceId: 'd' };
    const jellyfin = jellyfinStreamUrl('https://j', jf, 'x', 256, false, true);
    expect(jellyfin).toContain('&container=aac&');
    expect(jellyfin).toContain('&transcodingMaxAudioChannels=2');
    expect(seekBlockedOnConverted(jellyfin, source, 'jellyfin')).toBe(true);
    const navidrome = 'https://n/rest/stream.view?id=x&maxBitRate=256&format=mp3';
    expect(seekBlockedOnConverted(navidrome, source, 'subsonic')).toBe(true);
  });
});

test('the immersive badge describes the source and disappears after conversion', () => {
  const track = { ...mp3(384), codec: 'eac3', channels: 6, immersive: 'atmos' as const };
  const caps = { ac3: false, eac3: true, eac3Joc: false, ac4: false, truehd: false, spatializer: { available: true, enabled: true } };
  expect(audioBadge(track)).toBe('Dolby Atmos');
  expect(audioBadge({ channels: 6 })).toBe('5.1');
  expect(audioBadge({ channels: 8 })).toBe('7.1');
  expect(playbackFormat(track, null, caps, false)).toBe('Playing the 5.1 core');
  expect(playbackFormat(track, null, { ...caps, eac3Joc: true }, false)).toBe('Dolby Atmos decoding available');
  const served = predictServed(track, 256, 'blednify', true);
  expect(audioBadge(track, served)).toBeNull();
  expect(playbackFormat(track, served, caps, true)).toBe("Converted to stereo: this phone can't decode it");
});
