import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';

import { player, useAlbum, type AlbumView } from '@/core';
import { serverIdentity } from '@/core/catalog-pure';
import { libraryPinKey, type PinTarget } from '@/core/library-pins-pure';
import { removePin, togglePin, useLibraryPins } from '@/core/library-pins';
import { useServerBase, useSettings } from '@/core/settings';
import { hashHex } from '@/core/util';
import { nav } from '@/ui/nav';
import { showSheet, showToast, type SheetAnchor } from '@/ui/overlay';
import { makeStyles, space } from '@/ui/theme';
import { SheetAction, SheetHeader } from './ActionSheet';
import { Chip } from './Chip';
import { IconButton } from './IconButton';
import { QueueActions } from './QueueActions';

const icons = { album: 'disc-outline', artist: 'person-outline', playlist: 'list' } as const;

function openPin(target: PinTarget) {
  if (target.kind === 'album') nav.album(target.id, target.origin);
  else if (target.kind === 'artist') nav.artist(target.id, target.origin);
  else if (target.origin === 'remote') nav.serverPlaylist(target.id);
  else nav.playlist(target.id);
}

/** A server pin belongs to the server and account it was made on. */
function useLibraryPinScope(): string {
  const base = useServerBase();
  const settings = useSettings();
  return base ? hashHex(JSON.stringify([base, serverIdentity(settings)])) : '';
}

export function PinAction({ target }: { target: PinTarget }) {
  const scope = useLibraryPinScope();
  const pins = useLibraryPins();
  const key = libraryPinKey({ ...target, scope: target.origin === 'remote' ? scope : '' });
  const pinned = pins.some((pin) => libraryPinKey(pin) === key);
  return (
    <SheetAction
      icon="pin-outline"
      label={pinned ? 'Unpin from Library' : 'Pin to Library'}
      onPress={() => {
        const result = togglePin(target, scope);
        if (result === 'full') {
          // All six may belong to a different server, leaving no shelf to open the manager from.
          showSheet(<ManagePins />);
          showToast('Library has six pins. Remove a pin to add another.');
        } else showToast(result === 'pinned' ? 'Pinned to Library' : 'Removed from pins', 'success');
      }}
    />
  );
}

/** `extra`: entries of the screen that opened it (the album page's "Customize album"). */
export function openAlbumLibraryActions(album: AlbumView, anchor?: SheetAnchor, extra?: ReactNode) {
  showSheet(<AlbumLibraryActions album={album} extra={extra} />, { anchor });
}

function AlbumLibraryActions({ album, extra }: { album: AlbumView; extra?: ReactNode }) {
  const { tracks } = useAlbum(album.id, album.origin);
  return (
    <>
      <SheetHeader title={album.title} subtitle={album.artist} artworkUri={album.artworkUri} artworkLabel={album.title} />
      <QueueActions tracks={tracks} />
      <PinAction target={{ kind: 'album', id: album.id, origin: album.origin, title: album.title }} />
      {tracks.length ? (
        <SheetAction icon="radio-outline" label="Start radio" onPress={() => player.playTracks(tracks, 0, { radio: true })} />
      ) : null}
      {extra}
    </>
  );
}

function ManagePins() {
  const pins = useLibraryPins();
  return (
    <>
      <SheetHeader title="Library pins" subtitle={pins.length ? 'Choose a pin to remove it' : 'No pins yet'} />
      {pins.map((pin) => (
        <SheetAction key={libraryPinKey(pin)} icon={icons[pin.kind]} label={`Unpin ${pin.title}`} keepOpen onPress={() => removePin(pin)} />
      ))}
    </>
  );
}

export function LibraryPins() {
  const styles = useStyles();
  const pins = useLibraryPins();
  const scope = useLibraryPinScope();
  const visible = pins.filter((pin) => pin.origin === 'local' || pin.scope === scope);
  if (!visible.length) return null;
  return (
    <View style={styles.shelf}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pins}>
        {visible.map((pin) => <Chip key={libraryPinKey(pin)} icon={icons[pin.kind]} label={pin.title} onPress={() => openPin(pin)} />)}
      </ScrollView>
      <IconButton icon="pin-outline" label="Manage pins" onPress={() => showSheet(<ManagePins />)} />
    </View>
  );
}

const useStyles = makeStyles(() => ({
  shelf: { flexDirection: 'row', alignItems: 'center', paddingBottom: space.sm, paddingRight: space.sm },
  pins: { alignItems: 'center', paddingHorizontal: space.lg, gap: space.sm },
}));
