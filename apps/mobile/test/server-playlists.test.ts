// The pure part of server playlists (core/server-playlists-pure.ts) and how a Subsonic server's answer becomes the shape
// it reads (mapPlaylist / mapPlaylistDetail in core/subsonic.ts): mapping, the header while loading, why a playlist
// can't be shown, and the Library's merged list. The React Query hooks of core/server-playlists.ts are not covered.
import { describe, expect, test } from 'bun:test';

import { ApiError } from '../src/core/api-error';
import {
  playlistHeaderSource,
  playlistRows,
  playlistUnreachable,
  SERVER_PLAYLISTS_HEADING,
  toServerPlaylist,
} from '../src/core/server-playlists-pure';
import { mapPlaylist, mapPlaylistDetail, type SubPlaylist, type SubSong } from '../src/core/subsonic';
import type { Playlist, ServerPlaylist } from '../src/core/types';

const api = {
  id: 'pl1',
  name: 'Road trip',
  owner: 'demo',
  comment: 'for the car',
  public: false,
  trackCount: 12,
  durationMs: 2_400_000,
  artworkTrackId: 'pl-pl1',
  updatedAt: '2026-12-01T00:00:00Z',
};

describe('toServerPlaylist', () => {
  test('keeps what the app shows and drops the rest (public, updatedAt, the cover id)', () => {
    expect(toServerPlaylist(api, 'https://nd/cover/pl1')).toEqual({
      id: 'pl1',
      name: 'Road trip',
      owner: 'demo',
      comment: 'for the car',
      trackCount: 12,
      durationMs: 2_400_000,
      artworkUris: ['https://nd/cover/pl1'],
    });
  });

  test('no cover means no artwork, not an empty string in the list', () => {
    expect(toServerPlaylist(api, null).artworkUris).toEqual([]);
    expect(toServerPlaylist(api, '').artworkUris).toEqual([]);
  });
});

describe('playlistHeaderSource', () => {
  test('the loaded playlist wins over the row that was tapped', () => {
    expect(playlistHeaderSource('loaded', false, 'tapped')).toBe('loaded');
  });

  test('while loading, the tapped row stands in', () => {
    expect(playlistHeaderSource(undefined, false, 'tapped')).toBe('tapped');
  });

  test('after a failed load the tapped row is not shown as if it were current', () => {
    expect(playlistHeaderSource(undefined, true, 'tapped')).toBeUndefined();
  });

  test('a loaded playlist stays when a refresh fails', () => {
    expect(playlistHeaderSource('loaded', true, 'tapped')).toBe('loaded');
  });

  test('nothing tapped, nothing loaded: nothing', () => {
    expect(playlistHeaderSource(undefined, false, undefined)).toBeUndefined();
  });
});

describe('playlistUnreachable', () => {
  const err = (status: number) => new ApiError('x', status);

  test('nothing is wrong while loading, or when a refresh failed but the playlist is already there', () => {
    expect(playlistUnreachable(false, false, null)).toBe(false);
    expect(playlistUnreachable(true, true, err(500))).toBe(false);
    expect(playlistUnreachable(true, true, err(401))).toBe(false);
  });

  test('a rejected login (401, 403) is "refused"', () => {
    expect(playlistUnreachable(true, false, err(401))).toBe('refused');
    expect(playlistUnreachable(true, false, err(403))).toBe('refused');
  });

  test('a server error, a timeout or a network failure is "offline"', () => {
    expect(playlistUnreachable(true, false, err(500))).toBe('offline');
    expect(playlistUnreachable(true, false, new ApiError('Server did not respond in time'))).toBe('offline');
    expect(playlistUnreachable(true, false, new TypeError('Network request failed'))).toBe('offline');
    expect(playlistUnreachable(true, false, undefined)).toBe('offline');
  });

  test('a playlist that is gone (404) is not an outage', () => {
    expect(playlistUnreachable(true, false, err(404))).toBe(false);
  });
});

describe('playlistRows', () => {
  const local = (id: string): Playlist => ({ id, name: id, trackCount: 0, createdAt: '', updatedAt: '', artworkUris: [], importId: null });
  const server = (id: string): ServerPlaylist => ({ id, name: id, owner: null, comment: null, trackCount: 0, durationMs: 0, artworkUris: [] });

  test('the phone\'s playlists come first in their order, then the server\'s under one heading', () => {
    const rows = playlistRows([local('b'), local('a')], [server('s2'), server('s1')]);
    expect(rows.map((r) => (r.type === 'heading' ? `h:${r.title}` : `${r.type}:${r.playlist.id}`))).toEqual([
      'local:b',
      'local:a',
      `h:${SERVER_PLAYLISTS_HEADING}`,
      'server:s2',
      'server:s1',
    ]);
  });

  test('no server playlists means no heading (a Blednify server, or offline)', () => {
    expect(playlistRows([local('a')], []).map((r) => r.type)).toEqual(['local']);
    expect(playlistRows([], [])).toEqual([]);
  });

  test('a server with playlists but none on the phone still shows the heading', () => {
    expect(playlistRows([], [server('s')]).map((r) => r.type)).toEqual(['heading', 'server']);
  });

  test('a phone playlist and a server playlist with the same id stay two rows', () => {
    expect(playlistRows([local('x')], [server('x')])).toHaveLength(3);
  });
});

describe('a Subsonic playlist as the app reads it', () => {
  const sub: SubPlaylist = {
    id: 'p1',
    name: ' Gym ',
    comment: ' loud ',
    owner: 'demo',
    public: true,
    songCount: 3,
    duration: 600.4,
    changed: '2026-12-02T10:00:00Z',
    created: '2026-11-01T10:00:00Z',
    coverArt: 'pl-p1',
  };

  test('maps the fields, trims text and turns seconds into ms', () => {
    expect(mapPlaylist(sub)).toEqual({
      id: 'p1',
      name: 'Gym',
      owner: 'demo',
      comment: 'loud',
      public: true,
      trackCount: 3,
      durationMs: 600_400,
      artworkTrackId: 'pl-p1',
      updatedAt: '2026-12-02T10:00:00Z',
    });
  });

  test('fills the gaps: untitled, no owner or comment, count from the entries, updatedAt from created', () => {
    const p = mapPlaylist({ id: 'p2', name: '  ', owner: '', comment: ' ', created: 'c', entry: [{ id: 'a' }, { id: 'b' }] });
    expect(p).toMatchObject({
      name: 'Untitled playlist',
      owner: null,
      comment: null,
      public: false,
      trackCount: 2,
      durationMs: 0,
      artworkTrackId: null,
      updatedAt: 'c',
    });
    expect(mapPlaylist({ id: 'p3' })).toMatchObject({ name: 'Untitled playlist', trackCount: 0, updatedAt: '' });
  });

  test('the detail lists the songs in the server\'s order, a repeated song twice, folders left out', () => {
    const song = (id: string, extra: Partial<SubSong> = {}): SubSong => ({ id, title: id, ...extra });
    const d = mapPlaylistDetail({ ...sub, songCount: undefined, entry: [song('a'), song('dir', { isDir: true }), song('b'), song('a')] });
    expect(d.tracks.map((t) => t.id)).toEqual(['a', 'b', 'a']);
    expect(d.trackCount).toBe(3); // counted from the songs when the server gives no songCount
  });

  test('the detail trusts the server\'s songCount when it sends one', () => {
    expect(mapPlaylistDetail({ ...sub, songCount: 40, entry: [{ id: 'a' }] }).trackCount).toBe(40);
  });
});
