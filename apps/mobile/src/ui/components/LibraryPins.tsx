import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';

import { player, useAlbum, type AlbumView } from '@/core';
import { libraryPinKey, type PinTarget } from '@/core/library-pins-pure';
import { removePin, togglePin, useLibraryPins, useLibraryPinScope } from '@/core/library-pins';
import { nav } from '@/ui/nav';
import { showSheet, showToast, type SheetAnchor } from '@/ui/overlay';
import { makeStyles, space } from '@/ui/theme';
import { SheetAction, SheetHeader } from './ActionSheet';
import { Chip } from './Chip';
import { IconButton } from './IconButton';
import { t } from '@/i18n';

const icons = { album: 'disc-outline', artist: 'person-outline', playlist: 'list' } as const;

function openPin(target: PinTarget) {
  if (target.kind === 'album') nav.album(target.id, target.origin);
  else if (target.kind === 'artist') nav.artist(target.id, target.origin);
  else if (target.origin === 'remote') nav.serverPlaylist(target.id);
  else nav.playlist(target.id);
}

export function PinAction({ target }: { target: PinTarget }) {
  const scope = useLibraryPinScope();
  const pins = useLibraryPins();
  const key = libraryPinKey({ ...target, scope: target.origin === 'remote' ? scope : '' });
  const pinned = pins.some((pin) => libraryPinKey(pin) === key);
  return (
    <SheetAction
      icon="pin-outline"
      label={pinned ? t('Unpin from Library') : t('Pin to Library')}
      onPress={() => {
        const result = togglePin(target, scope);
        if (result === 'full') showToast(t('Library has six pins. Remove a pin to add another.'));
        else showToast(result === 'pinned' ? t('Pinned to Library') : t('Removed from pins'), 'success');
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
      <PinAction target={{ kind: 'album', id: album.id, origin: album.origin, title: album.title }} />
      {tracks.length ? (
        <SheetAction icon="radio-outline" label={t('Start radio')} onPress={() => player.playTracks(tracks, 0, { radio: true })} />
      ) : null}
      {extra}
    </>
  );
}

function ManagePins() {
  const pins = useLibraryPins();
  return (
    <>
      <SheetHeader title={t('Library pins')} subtitle={pins.length ? t('Choose a pin to remove it') : t('No pins yet')} />
      {pins.map((pin) => (
        <SheetAction key={libraryPinKey(pin)} icon={icons[pin.kind]} label={t('Unpin {name}', { name: pin.title })} keepOpen onPress={() => removePin(pin)} />
      ))}
    </>
  );
}

export function LibraryPins() {
  const styles = useStyles();
  const pins = useLibraryPins();
  const scope = useLibraryPinScope();
  if (!pins.length) return null;
  const visible = pins.filter((pin) => pin.origin === 'local' || pin.scope === scope);
  return (
    <View style={styles.shelf}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pins}>
        {visible.map((pin) => <Chip key={libraryPinKey(pin)} icon={icons[pin.kind]} label={pin.title} onPress={() => openPin(pin)} />)}
      </ScrollView>
      <IconButton icon="pin-outline" label={t('Manage pins')} onPress={() => showSheet(<ManagePins />)} />
    </View>
  );
}

const useStyles = makeStyles(() => ({
  shelf: { flexDirection: 'row', alignItems: 'center', paddingBottom: space.sm, paddingRight: space.sm },
  pins: { alignItems: 'center', paddingHorizontal: space.lg, gap: space.sm },
}));
