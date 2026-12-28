import { RoomIndicator } from './RoomsSheet';
import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fileStorageSupported, player, usePlayButton, usePlayer, useSleepTimer, type AppTrack } from '@/core';

import { spokenLabel } from '../../a11y';
import { deckPalette } from '../../deck-palette';
import { lcdTitleOf } from '../../lcd-title';
import { playerArtPane } from '../../layout-pure';
import { goBack, nav } from '../../nav';
import { showSheet } from '../../overlay';
import { makeStyles, space, useColors } from '../../theme';
import { Artwork } from '../Artwork';
import { BusyRing } from '../BusyRing';
import { REPEAT_LABEL, RepeatOne } from '../Deck';
import { LcdPanel, LcdReadout, LcdTitle } from '../deck/Lcd';
import { Knob, KnobButton, Led, MetalFrame, MetalTitleBar, PillButton, SeekGroove } from '../deck/parts';
import { DownloadButton } from '../DownloadButton';
import { IconButton } from '../IconButton';
import { LikeButton } from '../LikeButton';
import { PlaylistPicker } from '../PlaylistPicker';
import { Text } from '../Text';
import { openPlayerMenu } from './player-menu';
import { CastButton, CastLabel } from './CastPicker';
import { SleepTimerButton } from './SleepTimer';

/**
 * The player's first page in the Silver theme: the same controls as the immersive one, as a hardware player. The cover
 * sits in a metal frame, the title on the LCD, and the buttons are chrome caps. Nothing depends on the song, so skipping
 * never moves anything.
 */
export function SilverPage({
  track,
  height,
  width,
  side,
  withLyrics,
  onScrollToLyrics,
}: {
  track: AppTrack;
  height: number;
  /** The width of the column the player is in. */
  width: number;
  /** A turned phone: the cover on the left at full height, the device's controls on the right. */
  side: boolean;
  withLyrics: boolean;
  onScrollToLyrics: () => void;
}) {
  const styles = useStyles();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { mode, label } = usePlayButton();
  const shuffle = usePlayer((s) => s.shuffle);
  const repeat = usePlayer((s) => s.repeat);
  const timer = useSleepTimer();
  const d = deckPalette(colors);
  const small = height <= 740;
  // The cover fills the space left for it (the same for every song); until that is measured, a safe guess.
  const [box, setBox] = useState(0);
  const padBottom = insets.bottom + (small ? space.sm : space.md);
  // Turned: what is left under the title bar.
  const sideH = height - insets.top - TITLE_HEIGHT - space.sm - padBottom;
  const sideW = playerArtPane(width - insets.left - insets.right - space.md * 3, sideH);
  const art = side ? sideW - FRAME * 2 : Math.min(width - space.xl * 2, box > 0 ? box - FRAME * 2 : height * 0.33);

  const goArtist = () => {
    goBack();
    nav.artist(track.artistId, track.origin);
  };
  const goAlbum = () => {
    goBack();
    nav.album(track.albumId, track.origin);
  };

  return (
    <View style={[{ paddingTop: insets.top, paddingBottom: padBottom }, side ? { minHeight: height, paddingLeft: insets.left, paddingRight: insets.right } : { height }]}>
      <MetalTitleBar title="Now playing" height={TITLE_HEIGHT} />
      <View style={[styles.page, { gap: small ? space.sm : space.md }, side && [styles.pageSide, { paddingLeft: sideW + space.md * 2 }]]}>
        <View style={styles.top}>
          <Knob size={36}>
            <IconButton icon="chevron-down" label="Close player" size={20} diameter={36} onPress={goBack} />
          </Knob>
          <Pressable
            style={styles.album}
            disabled={!track.album}
            onPress={goAlbum}
            accessibilityRole="button"
            accessibilityLabel={spokenLabel(`Album ${track.album}`)}>
            <Text variant="caption" color={colors.text} numberOfLines={1} style={styles.bold}>
              {track.album || 'Single'}
            </Text>
            <CastLabel />
          </Pressable>
          <CastButton />
          <Knob size={36}>
            <RoomIndicator />
            <IconButton icon="ellipsis-horizontal" label="More options" size={20} diameter={36} onPress={() => openPlayerMenu(track)} />
          </Knob>
        </View>

        <View style={[styles.artArea, side && [styles.sideArt, { width: sideW, height: sideH }]]} onLayout={(e) => setBox(Math.floor(e.nativeEvent.layout.height))}>
          <MetalFrame pad={FRAME - 1.5}>
            <Artwork uri={track.artworkUri} label={track.album || track.title} size={art} radius={3} recyclingKey={track.key} priority="high" />
          </MetalFrame>
        </View>

        <Pressable onPress={goArtist} accessibilityRole="link" accessibilityLabel={spokenLabel(`${track.title}, artist ${track.artist}`)}>
          <LcdPanel style={side ? styles.lcdSide : styles.lcd}>
            <LcdReadout track={track} playing={mode !== 'play'} height={side ? 22 : 30} bars={20} />
            <View style={side ? styles.lcdTitleSide : styles.lcdTitle}>
              <LcdTitle text={lcdTitleOf(track)} size={20} />
            </View>
          </LcdPanel>
        </Pressable>

        <View style={styles.seek}>
          <SeekGroove key={track.key} fallbackDurationMs={track.durationMs} slop={14} />
        </View>

        <View style={styles.row}>
          <Lamp on={shuffle}>
            <KnobButton icon="shuffle" label={shuffle ? 'Shuffle on' : 'Shuffle off'} size={side ? 32 : 36} iconSize={side ? 16 : 18} onPress={player.toggleShuffle} />
          </Lamp>
          <KnobButton icon="play-skip-back" label="Previous" size={side ? 42 : 50} iconSize={side ? 20 : 24} onPress={player.previous} />
          <KnobButton icon={mode === 'play' ? 'play' : 'pause'} label={label} busy={mode === 'busy'} size={side ? 52 : 66} iconSize={side ? 25 : 31} lit onPress={player.togglePlay}>
            {mode === 'busy' ? <BusyRing size={side ? 48 : 60} color={d.glyph} /> : null}
          </KnobButton>
          <KnobButton icon="play-skip-forward" label="Next" size={side ? 42 : 50} iconSize={side ? 20 : 24} onPress={player.next} />
          <Lamp on={repeat !== 'off'}>
            <KnobButton icon="repeat" label={REPEAT_LABEL[repeat]} size={side ? 32 : 36} iconSize={side ? 16 : 18} onPress={player.cycleRepeat}>
              {repeat === 'one' ? <RepeatOne /> : null}
            </KnobButton>
          </Lamp>
        </View>

        <View style={styles.row}>
          <Knob size={40}>
            <LikeButton track={track} size={21} />
          </Knob>
          {fileStorageSupported && (track.origin === 'remote' || track.network) ? (
            <Knob size={40}>
              <DownloadButton track={track} size={21} />
            </Knob>
          ) : null}
          <Knob size={40}>
            <IconButton icon="add-circle-outline" label="Add to playlist" size={21} onPress={() => showSheet(<PlaylistPicker tracks={[track]} />)} />
          </Knob>
          {/* A running timer is a pill with the time left, too wide for a cap. */}
          {timer ? (
            <SleepTimerButton />
          ) : (
            <Knob size={40}>
              <SleepTimerButton />
            </Knob>
          )}
          <PillButton icon="list" label="Queue" height={36} onPress={nav.queue} />
        </View>

        {/* Always laid out (hidden without lyrics) so the page doesn't shift when it comes and goes. */}
        <View
          style={[styles.lyrics, !withLyrics && styles.hidden]}
          pointerEvents={withLyrics ? 'auto' : 'none'}
          accessibilityElementsHidden={!withLyrics}
          importantForAccessibility={withLyrics ? 'auto' : 'no-hide-descendants'}
          aria-hidden={!withLyrics}>
          <PillButton icon="chevron-down" label="Lyrics" spoken="Scroll to lyrics" height={28} onPress={onScrollToLyrics} />
        </View>
      </View>
    </View>
  );
}

/** A mode button with its lamp under it. */
function Lamp({ on, children }: { on: boolean; children: ReactNode }) {
  const styles = useStyles();
  return (
    <View>
      {children}
      <View pointerEvents="none" style={styles.lamp}>
        <Led on={on} />
      </View>
    </View>
  );
}

/** Metal around the cover on each side. */
const FRAME = 7;
const TITLE_HEIGHT = 20;

const useStyles = makeStyles(() => ({
  page: { flex: 1, paddingHorizontal: space.md, paddingTop: space.sm },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  album: { flex: 1, alignItems: 'center' },
  bold: { fontWeight: '700' },
  artArea: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  lcd: { height: 76 },
  lcdTitle: { height: 30, justifyContent: 'center' },
  lcdSide: { height: 58 },
  lcdTitleSide: { height: 24, justifyContent: 'center' },
  pageSide: { justifyContent: 'space-evenly' },
  sideArt: { position: 'absolute', flex: 0, left: space.md, top: space.sm },
  seek: { paddingHorizontal: space.xs },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.xs },
  lamp: { position: 'absolute', left: 0, right: 0, bottom: -13, alignItems: 'center' },
  lyrics: { alignSelf: 'center' },
  hidden: { opacity: 0 },
}));
