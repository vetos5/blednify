// Exercises the app's Subsonic client (src/core/subsonic.ts, stream-quality-pure.ts, subsonic-flavor's rule) against a real
// Subsonic / OpenSubsonic server (Navidrome, Codetta, ...): ping type and extensions, token auth, catalog paths the screens
// use, covers, lyrics, stars, server playlists, scrobbles and converted streams (checked with ffprobe, including `timeOffset`).
// Not a bun test (it needs a server with music, and prints PASS / FAIL / SKIP lines); run it with
//   SUBSONIC_URL=http://127.0.0.1:8111 SUBSONIC_USER=demo SUBSONIC_PASS=<app password> bun test/real/subsonic-check.ts
// ffprobe: the one on PATH, else the `jrottenberg/ffmpeg:6.1-alpine` docker image (FFPROBE_IMAGE overrides it).
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base = process.env.SUBSONIC_URL?.replace(/\/+$/, '');
const user = process.env.SUBSONIC_USER;
const pass = process.env.SUBSONIC_PASS;
if (!base || !user || !pass) {
  console.log('Set SUBSONIC_URL, SUBSONIC_USER and SUBSONIC_PASS (a Subsonic server with some music) to run this.');
  process.exit(0);
}
const sub = await import(new URL('../../src/core/subsonic.ts', import.meta.url).pathname);
const q = await import(new URL('../../src/core/stream-quality-pure.ts', import.meta.url).pathname);
const out = mkdtempSync(join(tmpdir(), 'subsonic-check-'));
let passed = 0;
const check = (name: string, cond: boolean, extra?: unknown) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra !== undefined ? '  ' + JSON.stringify(extra) : ''}`);
  if (!cond) process.exitCode = 1;
  else passed++;
};
const skip = (name: string, why: string) => console.log(`SKIP  ${name}  (${why})`);

const hasLocalFfprobe = spawnSync('ffprobe', ['-version']).status === 0;
function probeFile(bytes: Uint8Array, name: string): { format?: { format_name?: string; duration?: string; bit_rate?: string }; streams?: { codec_name?: string; codec_type?: string }[] } {
  writeFileSync(`${out}/${name}`, bytes);
  const args = ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams'];
  const r = hasLocalFfprobe
    ? spawnSync('ffprobe', [...args, `${out}/${name}`])
    : spawnSync('docker', ['run', '--rm', '-v', `${out}:/d:ro`, '--entrypoint', 'ffprobe', process.env.FFPROBE_IMAGE ?? 'jrottenberg/ffmpeg:6.1-alpine', ...args, `/d/${name}`]);
  try {
    return JSON.parse(r.stdout.toString() || '{}');
  } catch {
    return {};
  }
}
const audio = (p: ReturnType<typeof probeFile>) => p.streams?.find((s) => s.codec_type === 'audio');
const dur = (p: ReturnType<typeof probeFile>) => Number(p.format?.duration);
const fetchBytes = async (url: string, init?: RequestInit) => {
  const r = await fetch(url, init);
  return { r, bytes: new Uint8Array(await r.arrayBuffer()) };
};

// 1. ping, type, extensions, login
const salt = 'subsoniccheck01';
const auth = sub.subsonicAuthWithSalt(user, pass, salt);
const probe = await sub.probeSubsonic(base, auth);
check('probe: a Subsonic server, login ok', probe.isSubsonic && !probe.error, probe);
const type = String(probe.type ?? '').toLowerCase();
console.log(`      server type "${type}", ${probe.trackCount ?? '?'} songs`);
const bad = await sub.probeSubsonic(base, sub.subsonicAuthWithSalt(user, 'not-the-password', salt));
check('wrong password → "Wrong username or password"', bad.isSubsonic && bad.error === 'Wrong username or password', bad.error);
const anon = await sub.probeSubsonic(base, null);
check('address without a login still looks like Subsonic', anon.isSubsonic === true, anon);
const notSub = await sub.probeSubsonic('http://127.0.0.1:1', null);
check('unreachable address is "not Subsonic" with a message', notSub.isSubsonic === false && !!notSub.error, notSub.error);
const extensions: string[] | null = await sub.subsonicExtensions(base, auth);
check('getOpenSubsonicExtensions answers (a list; empty is fine)', Array.isArray(extensions), extensions);
const byOffset = type === 'navidrome' || !!extensions?.includes('transcodeOffset');
console.log(`      starts converted streams at timeOffset (the app's gate): ${byOffset}`);
if (type === 'codetta') check('Codetta lists transcodeOffset', !!extensions?.includes('transcodeOffset'), extensions);
const get = <T,>(p: string) => sub.subsonicGet(base, auth, p) as Promise<T>;

// 2. catalog
const health = await get<any>('/api/health');
check('health', health.ok && health.name === 'subsonic' && health.trackCount > 0, health);
const albums = await get<any>('/api/albums?limit=50');
check('albums', albums.items.length >= 1 && albums.items.every((a: any) => a.id && a.title), { n: albums.items.length, total: albums.total, first: albums.items[0]?.title });
const album = await get<any>(`/api/albums/${encodeURIComponent(albums.items[0].id)}`);
check('album detail + songs', album.tracks.length >= 1 && album.tracks.every((t: any) => t.id && t.title && t.durationMs > 0), { n: album.tracks.length, first: album.tracks[0] });
const artists = await get<any>('/api/artists?limit=500');
check('artists', artists.items.length >= 1 && artists.total === artists.items.length, { total: artists.total });
const art = await get<any>(`/api/artists/${encodeURIComponent(album.tracks[0].artistId || artists.items[0].id)}`);
check('artist detail', !!art.name && art.tracks.length >= 1 && art.albums.length >= 1, { name: art.name, albums: art.albums.length, tracks: art.tracks.length });
const all = await get<any>('/api/tracks?limit=200');
check('songs list (empty search3 pages the library)', all.items.length >= 3, { n: all.items.length, total: all.total });
const page2 = await get<any>('/api/tracks?limit=3&offset=3');
check('songs paging', page2.items.length >= 1 && page2.offset === 3 && !page2.items.some((t: any) => all.items.slice(0, 3).some((u: any) => u.id === t.id)));
const newest = await get<any>('/api/tracks?sort=added&limit=5');
check('songs sort=added: newest albums first', newest.items.length >= 1 && newest.items[0].addedAt >= newest.items[newest.items.length - 1].addedAt, { first: newest.items[0]?.title });
const song = all.items.find((t: any) => t.lossless) ?? all.items[0];
const word = String(album.tracks[0].artist).split(/\s+/)[0]!.toLowerCase();
const search = await get<any>(`/api/search?q=${encodeURIComponent(word)}&limit=20`);
check('search finds the artist\'s songs and albums', search.tracks.length >= 1 && search.albums.length >= 1, { t: search.tracks.length, al: search.albums.length, ar: search.artists.length });
const one = await get<any>(`/api/tracks/${encodeURIComponent(song.id)}`);
check('song by id', one.id === song.id && one.title === song.title);
const lookup = await get<any>(`/api/tracks/lookup?ids=${encodeURIComponent(song.id)},ea206178636729ac,${'0'.repeat(32)}`);
check('lookup by id (the other servers\' ids are ignored)', lookup.items.length === 1 && lookup.items[0].id === song.id, lookup.items.map((t: any) => t.id));
check('every song has the fields the app reads', all.items.every((t: any) => typeof t.id === 'string' && t.id && typeof t.albumId === 'string' && t.durationMs > 0 && typeof t.mimeType === 'string'), all.items.filter((t: any) => !t.albumId).map((t: any) => t.title));
check('ids are accepted as Subsonic ids by the shape test', all.items.every((t: any) => sub.isSubsonicId(t.id) && sub.isSubsonicId(t.albumId)), all.items[0]?.id);

// 3. covers
const coverId = album.artworkTrackId ?? song.id;
for (const [label, url] of [
  ['album', sub.subsonicCoverUrl(base, auth, coverId)],
  ['album, size=200', `${sub.subsonicCoverUrl(base, auth, coverId)}&size=200`],
  ['song id', sub.subsonicCoverUrl(base, auth, song.id)],
] as const) {
  const { r, bytes } = await fetchBytes(url);
  check(`cover (${label}) is an image`, r.ok && (r.headers.get('content-type') ?? '').startsWith('image/') && bytes.length > 100, { type: r.headers.get('content-type'), bytes: bytes.length });
}
const artistCover = artists.items[0].artworkTrackId;
if (artistCover) {
  const { r } = await fetchBytes(sub.subsonicCoverUrl(base, auth, artistCover));
  check('artist cover', r.ok && (r.headers.get('content-type') ?? '').startsWith('image/'), r.status);
} else skip('artist cover', 'artists carry no cover id');

// 4. lyrics (needs a song with lyrics: a synced .lrc / tag; otherwise only the empty answer is checked)
let withLyrics: any = null;
for (const t of all.items.slice(0, 60)) {
  const l = await get<any>(`/api/tracks/${encodeURIComponent(t.id)}/lyrics`);
  if (l.synced?.length || l.plain) {
    withLyrics = { t, l };
    break;
  }
}
const noLyr = await get<any>(`/api/tracks/${encodeURIComponent(all.items[all.items.length - 1].id)}/lyrics`);
check('lyrics: a song without any answers the empty shape', withLyrics?.t.id === all.items[all.items.length - 1].id || (noLyr.synced === null && noLyr.plain === null && noLyr.source === null), noLyr);
if (withLyrics) check('lyrics found: lines have time and text, no word-time tags left in', (withLyrics.l.synced ?? [{ timeMs: 0, text: withLyrics.l.plain }]).every((x: any) => typeof x.timeMs === 'number' && x.text !== undefined && !/<\d+:\d+/.test(x.text)), withLyrics.l.synced?.slice(0, 3) ?? withLyrics.l.plain);
else skip('lyrics found', 'no song has lyrics; put an .lrc next to a song');

// 5. stars round trip (what the like sync does), then scrobbles
const call = sub.subsonicClient(base, auth);
const starredIds = async () => sub.list((await call('getStarred2')).starred2?.song).map((s: any) => s.id) as string[];
const before = await starredIds();
await call('star', { id: song.id });
const during = await starredIds();
check('star written and read back (getStarred2)', during.includes(song.id) && during.length === before.length + (before.includes(song.id) ? 0 : 1), { before: before.length, during: during.length });
const starredSong = sub.list((await call('getStarred2')).starred2?.song).find((s: any) => s.id === song.id);
check('a starred song carries its star time', !Number.isNaN(Date.parse(starredSong?.starred ?? '')), starredSong?.starred);
if (!before.includes(song.id)) await call('unstar', { id: song.id });
const after = await starredIds();
check('unstar read back', after.length === before.length, { after: after.length });
await call('scrobble', { id: song.id, submission: 'false' });
await call('scrobble', { id: song.id, time: Date.now(), submission: 'true' });
check('now playing and a play with its own time are accepted', true);
let refused: unknown = null;
await call('scrobble', { id: 'no-such-song-id', submission: 'true' }).catch((e) => (refused = e));
console.log(`      scrobble of an unknown id: ${refused ? 'refused (' + (refused as Error).message + ')' : 'answered ok'}`);

// 6. server playlists (a server with none gives the empty list)
const pls = await get<any>('/api/server-playlists');
if (pls.items.length === 0) {
  check('no playlists: empty list', Array.isArray(pls.items));
  skip('playlist songs', 'the server has no playlist');
} else {
  check('playlists listed with names and counts', pls.items.every((p: any) => p.id && p.name && p.trackCount >= 0), pls.items.map((p: any) => [p.id, p.name, p.trackCount]));
  const pl = await get<any>(`/api/server-playlists/${encodeURIComponent(pls.items[0].id)}`);
  check('playlist songs in order', pl.tracks.length === pls.items[0].trackCount && pl.tracks.every((t: any) => t.id && t.durationMs > 0), { n: pl.tracks.length, first: pl.tracks[0]?.title });
  const cover = pls.items[0].artworkTrackId;
  if (cover) {
    const { r } = await fetchBytes(sub.subsonicCoverUrl(base, auth, cover) + '&size=200');
    check('playlist cover', r.ok && (r.headers.get('content-type') ?? '').startsWith('image/'), { id: cover, status: r.status });
  }
}

// 7. streams
const lossy = all.items.find((t: any) => !t.lossless && t.bitrate && t.bitrate <= 200 && t.durationMs > 20_000);
const quality = song.lossless ? song : (all.items.find((t: any) => t.bitrate > 200 && t.durationMs > 20_000) ?? song);
const orig = sub.subsonicStreamUrl(base, auth, quality.id, null);
const o1 = await fetchBytes(orig, { headers: { Range: 'bytes=100-199' } });
check('Original + Range → 206 slice', o1.r.status === 206 && o1.bytes.length === 100 && !!o1.r.headers.get('content-range'), { status: o1.r.status, cr: o1.r.headers.get('content-range') });
const o2 = await fetchBytes(orig);
const po = probeFile(o2.bytes, 'original.bin');
check('Original is the real file', o2.bytes.length === quality.sizeBytes && Math.abs(dur(po) - quality.durationMs / 1000) < 1, { bytes: o2.bytes.length, size: quality.sizeBytes, dur: dur(po), codec: audio(po)?.codec_name });
const full = quality.durationMs / 1000;
let fullConverted = full; // how long the 96 kbps copy of the whole song is (its encoder pads a little)
for (const kbps of [96, 160]) {
  const predicted = q.predictServed(quality, kbps, 'subsonic');
  const { r, bytes } = await fetchBytes(sub.subsonicStreamUrl(base, auth, quality.id, kbps));
  const p = probeFile(bytes, `q${kbps}.bin`);
  if (kbps === 96 && bytes.length !== quality.sizeBytes) fullConverted = dur(p);
  const rate = Number(p.format?.bit_rate) / 1000;
  const converted = bytes.length !== quality.sizeBytes;
  check(`${kbps} kbps: converted as predicted (${predicted ? 'convert' : 'original'}), about ${kbps} kbps (Opus may run up to 30% over), whole song`, converted === !!predicted && (!converted || (rate > kbps * 0.6 && rate < kbps * (audio(p)?.codec_name === 'opus' ? 1.3 : 1.15) && Math.abs(dur(p) - full) < 2)), { type: r.headers.get('content-type'), codec: audio(p)?.codec_name, kbps: Math.round(rate), dur: dur(p), cl: r.headers.get('content-length') });
  check(`${kbps} kbps: the app's stream-quality rules say it can't be sought natively`, predicted === null || q.seekBlockedOnConverted(sub.subsonicStreamUrl(base, auth, quality.id, kbps), quality, 'subsonic'));
}
// A download is asked for as MP3 at the rate.
{
  const { r, bytes } = await fetchBytes(sub.subsonicStreamUrl(base, auth, quality.id, 128, true));
  const p = probeFile(bytes, 'download.mp3');
  const rate = Number(p.format?.bit_rate) / 1000;
  check('download at 128 kbps is an MP3 of about 128 kbps with the song\'s length', audio(p)?.codec_name === 'mp3' && rate > 100 && rate < 150 && Math.abs(dur(p) - full) < 2, { type: r.headers.get('content-type'), kbps: Math.round(rate), dur: dur(p) });
}
// timeOffset: the converted stream starts there (the app seeks by reloading, `reloadAt`).
{
  const url = q.withTimeOffset(sub.subsonicStreamUrl(base, auth, quality.id, 96), 10);
  const { r, bytes } = await fetchBytes(url);
  const p = probeFile(bytes, 'offset.bin');
  const shorter = fullConverted - dur(p);
  if (byOffset) check('timeOffset=10 on a converted stream starts 10 s in (the app\'s gate says so)', converted(bytes) && Math.abs(shorter - 10) < 1.5, { shorter, dur: dur(p), full: fullConverted, type: r.headers.get('content-type') });
  else console.log(`      timeOffset=10 on a converted stream: ${Math.abs(shorter - 10) < 1.5 ? 'honoured' : 'ignored'} (the app does not rely on it here)`);
}
function converted(bytes: Uint8Array) {
  return bytes.length !== quality.sizeBytes;
}
if (lossy) {
  const { r, bytes } = await fetchBytes(sub.subsonicStreamUrl(base, auth, lossy.id, 256));
  check(`a ${lossy.bitrate} kbps song asked at 256 is served as it is`, bytes.length === lossy.sizeBytes, { status: r.status, type: r.headers.get('content-type') });
  const tail = await fetchBytes(q.withTimeOffset(sub.subsonicStreamUrl(base, auth, lossy.id, 256), 10));
  check('...and its timeOffset is ignored (so the app never uses one on an unconverted song)', tail.bytes.length === lossy.sizeBytes);
} else skip('a lossy song below the cap is served as it is', 'no such song');

console.log(`\n${passed} checks passed${process.exitCode ? ', some FAILED' : ''}`);
