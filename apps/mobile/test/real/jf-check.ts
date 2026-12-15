// Exercises the app's Jellyfin client (src/core/jellyfin*.ts) against a real server: login, catalog, covers, streams
// (Original with Range, converted AAC at 160 / 96 / 256, probed with the container's ffprobe), lyrics, favourites,
// playlists and play reports. Not a bun test (it needs the fixture library of the `jellyfin-test` docker container and
// prints PASS / FAIL lines); run it with `JELLYFIN_URL=http://127.0.0.1:8096 bun test/real/jf-check.ts`.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base = process.env.JELLYFIN_URL;
if (!base) {
  console.log('Set JELLYFIN_URL (a Jellyfin server with the jellyfin-test fixtures) to run this.');
  process.exit(0);
}
const jf = await import(new URL('../../src/core/jellyfin.ts', import.meta.url).pathname);
const out = mkdtempSync(join(tmpdir(), 'jf-check-'));
const ok: string[] = [];
const check = (name: string, cond: boolean, extra?: unknown) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra !== undefined ? '  ' + JSON.stringify(extra) : ''}`);
  if (!cond) process.exitCode = 1;
  else ok.push(name);
};
const ffprobe = (file: string) =>
  JSON.parse(
    spawnSync('docker', ['exec', 'jellyfin-test', '/usr/lib/jellyfin-ffmpeg/ffprobe', '-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]).stdout.toString() || '{}',
  );
const toContainer = (local: string, name: string) => {
  spawnSync('docker', ['cp', local, `jellyfin-test:/tmp/${name}`]);
  return `/tmp/${name}`;
};

// 1. probe + login
const bad = await jf.probeJellyfin(base, { user: process.env.JELLYFIN_USER ?? 'demo', password: 'wrong', deviceId: 'jf-check' });
check('wrong password → "Wrong username or password"', bad.isJellyfin && bad.error === 'Wrong username or password', bad.error);
const probe = await jf.probeJellyfin(base, { user: process.env.JELLYFIN_USER ?? 'demo', password: (process.env.JELLYFIN_PASSWORD ?? 'demo-pass-123'), deviceId: 'jf-check' });
check('login ok, music library found', !!probe.auth && (probe.trackCount ?? 0) > 100, { version: probe.version, songs: probe.trackCount });
const auth = probe.auth!;
const notJf = await jf.probeJellyfin('http://127.0.0.1:1', null).catch((e: Error) => e);
check('unreachable server throws (caller words it)', notJf instanceof Error, String((notJf as Error).message).slice(0, 60));
const get = <T,>(p: string) => jf.jellyfinGet(base, auth, p) as Promise<T>;

// 2. catalog
const health = await get<any>('/api/health');
check('health', health.ok && health.name === 'jellyfin' && health.trackCount > 100, health);
const albums = await get<any>('/api/albums?limit=10');
check('albums', albums.items.length === albums.total && albums.total >= 3, { total: albums.total, titles: albums.items.map((a: any) => a.title).slice(0, 4) });
const lossless = albums.items.find((a: any) => a.title === 'Lossless Album');
const album = await get<any>(`/api/albums/${lossless.id}`);
check('album detail + songs', album.tracks.length === 1 && album.tracks[0].lossless && album.tracks[0].rgTrackGain === -7.5, { t: album.tracks[0] });
const track = album.tracks[0];
const artists = await get<any>('/api/artists?limit=500');
// Jellyfin 10.10's /Artists counts one fewer than it lists (63 vs 64 items); the app raises the total to what the page holds.
check('artists', artists.total > 20 && artists.items.length >= artists.total, { total: artists.total, items: artists.items.length });
const art = await get<any>(`/api/artists/${track.artistId}`);
check('artist detail', art.name === 'Test Artist' && art.tracks.length >= 1, { name: art.name, albums: art.albums.length, tracks: art.tracks.length });
const search = await get<any>('/api/search?q=lossless&limit=10');
check('search', search.tracks.some((t: any) => t.id === track.id) && search.albums.length >= 1, { t: search.tracks.length, al: search.albums.length, ar: search.artists.length });
const newest = await get<any>('/api/tracks?sort=added&limit=5');
check('tracks sort=added newest first', newest.items.every((t: any, i: number, a: any[]) => i === 0 || a[i - 1].addedAt >= t.addedAt), { first: newest.items[0].title, total: newest.total });
const page2 = await get<any>('/api/tracks?sort=title&limit=50&offset=50');
check('tracks paging', page2.items.length === 50 && page2.offset === 50 && page2.total > 200);
const lookup = await get<any>(`/api/tracks/lookup?ids=${track.id},ea206178636729ac,${'0'.repeat(32)}`);
check('lookup by id (foreign + unknown ids ignored)', lookup.items.length === 1 && lookup.items[0].id === track.id);
const m4a = (await get<any>('/api/tracks?q=Lurk&limit=5')).items.find((t: any) => /m4a|mp4|aac/.test(t.mimeType));
check('an m4a song maps to audio/mp4 with codec + bitrate', !!m4a && m4a.mimeType === 'audio/mp4' && m4a.bitrate > 0, m4a && { mime: m4a.mimeType, codec: m4a.codec, kbps: m4a.bitrate, lossless: m4a.lossless });

// 3. cover
const coverUrl = jf.jellyfinCoverUrl(base, auth, jf.coverId(track.id)) + '&maxWidth=256';
const cover = await fetch(coverUrl);
const coverBytes = new Uint8Array(await cover.arrayBuffer());
writeFileSync(`${out}/cover.bin`, coverBytes);
check('cover (maxWidth=256) is an image', cover.ok && (cover.headers.get('content-type') ?? '').startsWith('image/') && coverBytes.length > 100, { type: cover.headers.get('content-type'), bytes: coverBytes.length });
const albumCover = await fetch(jf.jellyfinCoverUrl(base, auth, album.artworkTrackId));
check('album cover', albumCover.ok, albumCover.status);

// 4. streams
const FILE = track.sizeBytes as number;
const orig = jf.jellyfinStreamUrl(base, auth, track.id, null);
const r1 = await fetch(orig, { headers: { Range: 'bytes=1000-1999' } });
const b1 = new Uint8Array(await r1.arrayBuffer());
check('Original + Range → 206 slice of the real file', r1.status === 206 && b1.length === 1000 && r1.headers.get('content-range') === `bytes 1000-1999/${FILE}` && r1.headers.get('content-type') === 'audio/flac', { status: r1.status, cr: r1.headers.get('content-range'), type: r1.headers.get('content-type') });
const full = await fetch(orig);
const fullBytes = new Uint8Array(await full.arrayBuffer());
writeFileSync(`${out}/original.flac`, fullBytes);
const po = ffprobe(toContainer(`${out}/original.flac`, 'original.flac'));
check('Original is the untouched FLAC', fullBytes.length === FILE && po.streams?.[0]?.codec_name === 'flac' && Math.abs(Number(po.format.duration) - 60) < 0.5, { bytes: fullBytes.length, codec: po.streams?.[0]?.codec_name, dur: po.format?.duration });
for (const kbps of [160, 96, 256]) {
  const u = jf.jellyfinStreamUrl(base, auth, track.id, kbps);
  const t0 = Date.now();
  const r = await fetch(u, { headers: { Range: 'bytes=0-' } });
  const bytes = new Uint8Array(await r.arrayBuffer());
  writeFileSync(`${out}/q${kbps}.aac`, bytes);
  const p = ffprobe(toContainer(`${out}/q${kbps}.aac`, `q${kbps}.aac`));
  const s = p.streams?.[0];
  const rate = Number(p.format?.bit_rate) / 1000;
  check(`${kbps} kbps → AAC-LC ≈ ${kbps} kbps (${Date.now() - t0} ms)`, r.ok && s?.codec_name === 'aac' && s?.profile === 'LC' && rate > kbps * 0.85 && rate < kbps * 1.15, { status: r.status, type: r.headers.get('content-type'), accept: r.headers.get('accept-ranges'), cl: r.headers.get('content-length'), kbps: Math.round(rate), dur: Number(p.format?.duration).toFixed(1) });
}
const lossy = (await get<any>('/api/tracks?q=Lurk&limit=5')).items[0];
const lossyUrl = jf.jellyfinStreamUrl(base, auth, lossy.id, 256);
const rl = await fetch(lossyUrl, { headers: { Range: 'bytes=0-99' } });
check(`a ${lossy.bitrate} kbps song at 256 is served as it is (Range works)`, lossy.bitrate <= 256 ? rl.status === 206 : true, { status: rl.status, type: rl.headers.get('content-type'), kbps: lossy.bitrate });

// 5. lyrics
const lyr = await get<any>(`/api/tracks/${track.id}/lyrics`);
check('lyrics synced', lyr.synced?.length === 3 && lyr.synced[1].timeMs === 5000 && lyr.source === 'embedded', lyr.synced);
const noLyr = await get<any>(`/api/tracks/${lossy.id}/lyrics`);
check('no lyrics → empty answer', noLyr.synced === null && noLyr.plain === null);

// 6. favourites round trip
const call = jf.jellyfinClient(base, auth);
const favs0 = await jf.fetchFavourites(call, `${base}|${auth.userId}`, auth.userId);
await jf.setFavourite(call, auth.userId, track.id, true);
const favs1 = await jf.fetchFavourites(call, `${base}|${auth.userId}`, auth.userId);
check('favourite written and read back', favs1.length === favs0.length + 1 && favs1.some((i: any) => i.Id === track.id));
await jf.setFavourite(call, auth.userId, track.id, false);
const favs2 = await jf.fetchFavourites(call, `${base}|${auth.userId}`, auth.userId);
check('un-favourite read back', favs2.length === favs0.length);

// 7. playlists (a fresh server has none: the empty answer is the check, the rest needs one)
const pls = await get<any>('/api/server-playlists');
if (pls.items.length === 0) {
  check('no playlists: empty list', Array.isArray(pls.items));
  console.log('SKIP  playlist songs in order  (the server has no playlist)');
} else {
  check('playlists listed', pls.items.length >= 1, pls.items.map((p: any) => [p.name, p.trackCount]));
  const pl = await get<any>(`/api/server-playlists/${pls.items[0].id}`);
  check('playlist songs in order', pl.tracks.length === pls.items[0].trackCount && pl.tracks[0].id === track.id, pl.tracks.map((t: any) => t.title));
}

// 8. play reports
const sid = 'check' + Date.now();
await call('POST', '/Sessions/Playing', jf.playingBody({ id: track.id, sessionId: sid, positionMs: 0, transcoding: false }));
const sessions: any[] = await call('GET', '/Sessions');
check('now playing shows in /Sessions', sessions.some((s) => s.NowPlayingItem?.Id === track.id && s.DeviceId === 'jf-check'), sessions.map((s) => [s.DeviceName, s.NowPlayingItem?.Name]));
await call('POST', '/Sessions/Playing/Progress', jf.playingBody({ id: track.id, sessionId: sid, positionMs: 30_000, transcoding: false }));
const before = (await get<any>(`/api/tracks/${track.id}`)).id;
await call('POST', '/Sessions/Playing/Stopped', jf.stoppedBody({ id: track.id, sessionId: sid, positionMs: track.durationMs }));
const ud = async () => (await call<any>('GET', `/Items?ids=${track.id}&userId=${auth.userId}`)).Items[0].UserData;
const u1 = await ud();
check('Stopped at the end counts a play', u1.Played === true && u1.PlayCount >= 1, u1);
await jf.markPlayed(call, auth.userId, track.id, '2026-12-01T10:00:00.000Z');
const u2 = await ud();
check('queued play marked with its own time', u2.PlayCount === u1.PlayCount + 1 && u2.LastPlayedDate?.startsWith('2026-12-01'), u2);
void before;
console.log(`\n${ok.length} checks passed`);
