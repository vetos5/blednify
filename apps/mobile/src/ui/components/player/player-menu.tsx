import { RoomMenuEntry } from './RoomsSheet';
/** The player's "more" menu: what the player has no button for. */
import { type AppTrack } from '@/core';

import { goBack } from '../../nav';
import { useColors } from '../../theme';
import { isTv } from '../../tv/tv';
import { SheetAction } from '../ActionSheet';
import { openTrackActions } from '../TrackActions';
import { openSoundSheet } from './SoundSheet';
import { openPlayerStyle } from './StylePicker';

export function openPlayerMenu(track: AppTrack) {
  // The TV's player has no download button.
  openTrackActions(track, { beforeNavigate: goBack, nowPlaying: { playlist: true, download: !isTv }, extra: <PlayerEntries /> });
}

function PlayerEntries() {
  // The metal themes and the TV draw their own player: there is no style to pick.
  const silver = useColors().silver;
  return (
    <>
      <SheetAction icon="options-outline" label="Sound" keepOpen onPress={() => openSoundSheet()} />
      <RoomMenuEntry />
      {silver || isTv ? null : <SheetAction icon="color-palette-outline" label="Player style" keepOpen onPress={openPlayerStyle} />}
    </>
  );
}
