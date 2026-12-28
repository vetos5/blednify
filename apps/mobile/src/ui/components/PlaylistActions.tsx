import { View } from 'react-native';

import {
  createPlaylist,
  deletePlaylist,
  renamePlaylist,
  saveServerPlaylistCopy,
  shareableIds,
  type AppTrack,
  type Playlist,
  type ServerPlaylist,
} from '@/core';

import { attempt } from '../actions';
import { nav } from '../nav';
import { showSheet, showToast, type SheetAnchor } from '../overlay';
import { confirm } from './ConfirmSheet';
import { SheetAction, SheetHeader } from './ActionSheet';
import { PinAction } from './LibraryPins';
import { PromptSheet } from './PromptSheet';
import { PlaylistQueueActions, ServerPlaylistQueueActions } from './QueueActions';
import { openShare } from './ShareSheet';
import { plural } from '@/ui/format';
import { isTv } from '@/ui/tv/tv';

/** Ask for a name, create the playlist and open it. */
export function promptNewPlaylist() {
  showSheet(
    <PromptSheet
      title="New playlist"
      placeholder="Playlist name"
      submitLabel="Create"
      onSubmit={async (name) => {
        const id = await attempt(createPlaylist(name));
        if (id) nav.playlist(id);
      }}
    />,
  );
}

export function openPlaylistActions(
  p: Playlist,
  opts: { onDeleted?: () => void; anchor?: SheetAnchor; tracks?: readonly AppTrack[] } = {},
) {
  // Only songs on the server can be opened by someone else.
  const shareable = opts.tracks ? shareableIds(opts.tracks) : [];
  showSheet(
    <View>
      <SheetHeader title={p.name} subtitle={plural(p.trackCount, 'song')} />
      <PlaylistQueueActions id={p.id} />
      <PinAction target={{ kind: 'playlist', origin: 'local', id: p.id, title: p.name }} />
      {shareable.length && !isTv ? (
        <SheetAction
          icon="share-outline"
          label={shareable.length < p.trackCount ? `Share ${shareable.length} server songs` : 'Share'}
          keepOpen
          onPress={() =>
            openShare({
              target: { kind: 'playlist', name: p.name, trackIds: shareable },
              title: p.name,
              subtitle: `${shareable.length} ${shareable.length === 1 ? 'song' : 'songs'}`,
              artworkUri: p.artworkUris[0] ?? null,
            })
          }
        />
      ) : null}
      <SheetAction
        icon="pencil-outline"
        label="Rename"
        keepOpen
        onPress={() =>
          showSheet(
            <PromptSheet
              title="Rename playlist"
              initialValue={p.name}
              onSubmit={(name) => void attempt(renamePlaylist(p.id, name), 'Playlist renamed')}
            />,
          )
        }
      />
      <SheetAction
        icon="trash-outline"
        label="Delete playlist"
        destructive
        onPress={() =>
          confirm({
            title: 'Delete playlist?',
            message: `“${p.name}” will be deleted. Its songs stay in your library.`,
            confirmLabel: 'Delete',
            destructive: true,
            onConfirm: async () => {
              const ok = await attempt(
                deletePlaylist(p.id).then(() => true),
                'Playlist deleted',
              );
              if (ok) opts.onDeleted?.();
            },
          })
        }
      />
    </View>,
    { anchor: opts.anchor },
  );
}

/** Copies a server playlist into a new phone playlist, with a toast that opens it. */
export async function saveServerPlaylistCopyAndTell(p: Pick<ServerPlaylist, 'id' | 'name'>) {
  const id = await attempt(saveServerPlaylistCopy(p.id));
  if (id) showToast(`Saved “${p.name}” to your playlists`, 'success', { label: 'Open', onPress: () => nav.playlist(id) });
}

/** Actions for a playlist kept on the server: read-only, so only copying it to the phone. */
export function openServerPlaylistActions(p: ServerPlaylist, opts: { anchor?: SheetAnchor; user?: string } = {}) {
  showSheet(
    <View>
      <SheetHeader title={p.name} subtitle={serverPlaylistSubtitle(p, opts.user)} />
      <ServerPlaylistQueueActions id={p.id} />
      <PinAction target={{ kind: 'playlist', origin: 'remote', id: p.id, title: p.name }} />
      <SheetAction icon="copy-outline" label="Save a copy" onPress={() => void saveServerPlaylistCopyAndTell(p)} />
    </View>,
    { anchor: opts.anchor },
  );
}

/** "On your server · 12 songs", plus who made it. */
export function serverPlaylistSubtitle(p: Pick<ServerPlaylist, 'trackCount' | 'owner'>, user?: string): string {
  const by = p.owner && p.owner !== user ? ` · by ${p.owner}` : '';
  return `On your server · ${plural(p.trackCount, 'song')}${by}`;
}
