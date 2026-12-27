import { CastMenuEntry } from './CastPicker';
import { RoomMenuEntry } from './RoomsSheet';
/** The player's "more" menu: the song's actions, after what belongs to the player itself. */
import { type AppTrack } from '@/core';

import { goBack } from '../../nav';
import { useColors } from '../../theme';
import { SheetAction } from '../ActionSheet';
import { openTrackActions } from '../TrackActions';
import { openSoundSheet } from './SoundSheet';
import { openPlayerStyle } from './StylePicker';

export function openPlayerMenu(track: AppTrack) {
  openTrackActions(track, { beforeNavigate: goBack, extra: <PlayerEntries /> });
}

function PlayerEntries() {
  // The metal themes draw their own player: there is no style to pick.
  const silver = useColors().silver;
  return (
    <>
      {silver ? null : <SheetAction icon="color-palette-outline" label="Player style" keepOpen onPress={openPlayerStyle} />}
      <CastMenuEntry />
      <RoomMenuEntry />
      <SheetAction icon="options-outline" label="Sound" keepOpen onPress={() => openSoundSheet()} />
    </>
  );
}
