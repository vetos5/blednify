import { RoomIndicator, RoomMenuEntry } from '@/ui/components/player/RoomsSheet';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import {
  GestureDetector,
  useNativeGesture,
  usePanGesture,
  useSimultaneousGestures,
} from 'react-native-gesture-handler';
import Animated, {
  Easing,
  interpolate,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import {
  albumLookKey,
  hasLyrics,
  player,
  useAlbumLook,
  useCoverColors,
  useLite,
  useLookImage,
  useLyrics,
  usePlayButton,
  usePlayer,
  usePrefetchLyrics,
  useThemePref,
  type AppTrack,
  type RepeatMode,
} from '@/core';
import { Artwork, ArtworkBackdrop } from '@/ui/components/Artwork';
import { Backdrop as ThemeBackdrop } from '@/ui/components/Backdrop';
import { DownloadButton } from '@/ui/components/DownloadButton';
import { EmptyState } from '@/ui/components/EmptyState';
import { ImmersiveStatusBar } from '@/ui/components/ImmersiveStatusBar';
import { Icon } from '@/ui/components/Icon';
import { IconButton } from '@/ui/components/IconButton';
import { LikeButton } from '@/ui/components/LikeButton';
import { PlaylistPicker } from '@/ui/components/PlaylistPicker';
import { BusyRing } from '@/ui/components/BusyRing';
import { ArtistCard } from '@/ui/components/player/ArtistCard';
import { CassetteArt } from '@/ui/components/player/CassetteArt';
import { FileInfoCard } from '@/ui/components/player/FileInfoCard';
import { LyricsCard } from '@/ui/components/player/LyricsCard';
import { LyricSlot, QualityLabel } from '@/ui/components/player/parts';
import { CastButton, CastLabel } from '@/ui/components/player/CastPicker';
import { openPlayerMenu } from '@/ui/components/player/player-menu';
import { PosterArt } from '@/ui/components/player/PosterArt';
import { SilverPage } from '@/ui/components/player/SilverPage';
import { useSilverWindows } from '@/ui/components/SilverWindow';
import { SleepTimerButton } from '@/ui/components/player/SleepTimer';
import { UpNextCard } from '@/ui/components/player/UpNextCard';
import { VinylArt } from '@/ui/components/player/VinylArt';
import { PressableScale } from '@/ui/components/PressableScale';
import { SeekBar } from '@/ui/components/SeekBar';
import { StatusBarScrim } from '@/ui/components/StatusBarScrim';
import { Text } from '@/ui/components/Text';
import { SidePane, type PaneTab } from '@/ui/components/player/SidePane';
import { DesktopNowPlaying } from '@/ui/desktop/NowPlaying';
import { haptics } from '@/ui/haptics';
import { useIsWide, useScreenShape } from '@/ui/layout';
import { playerArtPane, readableMargin, tabletPlayerWidth } from '@/ui/layout-pure';
import { useLook, usePlayerStyle, type Look } from '@/ui/look';
import { goBack, nav } from '@/ui/nav';
import { dropScreenToast, showSheet, veilScreenToast } from '@/ui/overlay';
import { useTransitionSettled } from '@/ui/transition';
import { isTv } from '@/ui/tv/tv';
import { TvPlayer } from '@/ui/tv/TvPlayer';
import { titleFont, useTitleFonts } from '@/ui/title-font';
import { blend, ForceDark, makeStyles, PaletteScope, radius, space, useColors, webLayer, withAlpha } from '@/ui/theme';
import { spokenLabel } from '@/ui/a11y';

import { QueueList } from './queue';

const DISMISS_DISTANCE = 140;
/** The widest the player's controls and cards grow on a tablet. */
const TABLET_CONTROLS = 600;
const TABLET_CARDS = 720;
/** The widest art of a turned phone's player to its height: the cassette's shape. */
const CASSETTE_ASPECT = 1.56;
const IS_WEB = Platform.OS === 'web';

const dismiss = goBack;

/** Finishes a pull-down: closes past the distance or on a flick, otherwise springs back. */
function settleSheet(y: SharedValue<number>, translationY: number, velocityY: number, screenH: number) {
  'worklet';
  // A turned phone is short: the same share of the screen closes it.
  if (translationY > Math.min(DISMISS_DISTANCE, screenH * 0.3) || velocityY > 1100) {
    // The route changes only after the slide-out; the player's own note goes with the sheet now: hidden on this
    // thread at once, then dropped on JS.
    veilScreenToast();
    scheduleOnRN(dropScreenToast);
    y.set(
      withTiming(screenH, { duration: 200, easing: Easing.out(Easing.quad) }, (done) => {
        if (done) scheduleOnRN(dismiss);
      }),
    );
  } else {
    y.set(withSpring(0, { damping: 22, stiffness: 260 }));
  }
}

/**
 * Web pull-down-to-close. On web the scroll view isn't wrapped in a gesture detector: the detector puts
 * `touch-action: none` on it, so touch never scrolled the page. The browser scrolls natively instead, and
 * a drag that starts at the top and moves down cancels its touchmoves and drags the sheet.
 */
function useWebPullToDismiss(
  ref: RefObject<ComponentRef<typeof View> | null>,
  scrollY: SharedValue<number>,
  y: SharedValue<number>,
  screenH: number,
) {
  useEffect(() => {
    const el = ref.current as unknown as HTMLElement | null;
    if (!IS_WEB || !el?.addEventListener) return;
    let startY = 0;
    let lastY = 0;
    let lastT = 0;
    let velocity = 0;
    let claim: 'none' | 'pull' | 'scroll' = 'none';
    const onStart = (e: TouchEvent) => {
      startY = lastY = e.touches[0]?.clientY ?? 0;
      lastT = e.timeStamp;
      velocity = 0;
      claim = e.touches.length > 1 ? 'scroll' : 'none';
    };
    const onMove = (e: TouchEvent) => {
      const touchY = e.touches[0]?.clientY ?? lastY;
      const dy = touchY - startY;
      if (claim === 'none') {
        if (scrollY.get() > 1 || dy < 0) claim = 'scroll';
        else if (dy > 0) claim = 'pull';
      }
      if (claim !== 'pull') return;
      if (e.cancelable) e.preventDefault();
      if (e.timeStamp > lastT) velocity = ((touchY - lastY) / (e.timeStamp - lastT)) * 1000;
      lastY = touchY;
      lastT = e.timeStamp;
      y.set(Math.max(0, dy));
    };
    const onEnd = () => {
      if (claim === 'pull') settleSheet(y, lastY - startY, velocity, screenH);
      claim = 'none';
    };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
    };
  }, [ref, scrollY, y, screenH]);
}

/** Immersive screen over artwork: stays dark in light themes. */
export default function PlayerScreen() {
  const wide = useIsWide();
  const [sheetDown, setSheetDown] = useState(false);
  const silver = useColors().silver;
  if (isTv) {
    return (
      <ForceDark>
        <ImmersiveStatusBar />
        <TvNowPlaying />
      </ForceDark>
    );
  }
  // The Silver theme's player is a silver device, not a dark sheet over the cover: the theme's own bar and palette.
  if (silver && !wide) return <PlayerScreenContent onSheetDownChange={setSheetDown} />;
  return (
    <ForceDark>
      <ImmersiveStatusBar released={sheetDown} />
      {wide ? <WideNowPlaying /> : <PlayerScreenContent onSheetDownChange={setSheetDown} />}
    </ForceDark>
  );
}

/** The style and colors of the player for the song playing (a custom album look counts in the Poster style). */
function usePlayerLook(current: AppTrack | null): Look & { art: string | null; ownArt: boolean; font?: string } {
  const poster = usePlayerStyle() === 'poster';
  useTitleFonts();
  const custom = useAlbumLook(current && poster ? albumLookKey(current.origin, current.albumId) : null);
  const own = useLookImage(custom?.poster);
  const art = own ?? current?.artworkUri ?? null;
  const look = useLook({ uri: art, label: current?.album || current?.title || '', place: 'player', accent: custom?.accent });
  // The next cover's colors are read ahead, so a skip changes art and colors together.
  const next = usePlayer((s) => s.queue[s.index + 1]);
  useCoverColors(next?.artworkUri, look.palette !== null);
  return { ...look, art, ownArt: !!own, font: custom?.font };
}

/** Wide layout: the desktop view as it is, in the cover's colors where the settings ask for them. */
function WideNowPlaying() {
  const look = usePlayerLook(usePlayer((s) => s.current));
  return (
    <PaletteScope value={look.palette}>
      <DesktopNowPlaying />
    </PaletteScope>
  );
}

/** The TV's own player, in the cover's colors like the others. */
function TvNowPlaying() {
  const current = usePlayer((s) => s.current);
  const look = usePlayerLook(current);
  return (
    <PaletteScope value={look.palette}>
      <TvPlayer backdrop={<Backdrop uri={current?.artworkUri ?? null} look={look} split={false} />} />
    </PaletteScope>
  );
}

function PlayerScreenContent({ onSheetDownChange }: { onSheetDownChange: (down: boolean) => void }) {
  const current = usePlayer((s) => s.current);
  const look = usePlayerLook(current);
  return (
    <PaletteScope value={look.palette}>
      <PlayerSheet current={current} look={look} onSheetDownChange={onSheetDownChange} />
    </PaletteScope>
  );
}

function PlayerSheet({
  current,
  look,
  onSheetDownChange,
}: {
  current: AppTrack | null;
  look: ReturnType<typeof usePlayerLook>;
  onSheetDownChange: (down: boolean) => void;
}) {
  const styles = useStyles();
  const { width: screenW, height: screenH } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const shape = useScreenShape();
  // A landscape tablet keeps the song in a column and shows the lyrics or the queue beside it.
  const twoPanes = shape.tablet && shape.split && current !== null;
  const paneW = twoPanes ? tabletPlayerWidth(screenW) : screenW;
  const [paneTab, setPaneTab] = useState<PaneTab>('lyrics');
  const y = useSharedValue(0);
  // Once the sheet's top edge passes the middle of the status bar the clock sits over the page beneath, so the
  // player's light bar hands back to the theme's (it was white on white while dismissing over a Daylight page).
  const releaseAt = Math.max(insets.top / 2, 1);
  useAnimatedReaction(
    () => y.get() > releaseAt,
    (down, before) => {
      if (down !== (before ?? false)) scheduleOnRN(onSheetDownChange, down);
    },
  );
  const scrollY = useSharedValue(0);
  const listDrag = useSharedValue(false);
  const scrollRef = useRef<Animated.ScrollView>(null);
  const sheetRef = useRef<ComponentRef<typeof View>>(null);
  // The first page fills the scroll viewport exactly; window height can disagree with it on Android.
  const [pageH, setPageH] = useState(screenH);

  const native = useNativeGesture();

  const pan = usePanGesture({
    activeOffsetY: 14,
    failOffsetX: [-24, 24],
    onActivate: () => {
      'worklet';
      listDrag.set(scrollY.get() > 1);
    },
    onUpdate: (e) => {
      'worklet';
      if (!listDrag.get()) {
        y.set(Math.max(0, e.translationY));
      }
    },
    onDeactivate: (e) => {
      'worklet';
      if (listDrag.get()) return;
      settleSheet(y, e.translationY, e.velocityY, screenH);
    },
  });

  const gesture = useSimultaneousGestures(pan, native);
  useWebPullToDismiss(sheetRef, scrollY, y, screenH);

  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (e) => {
      scrollY.set(e.contentOffset.y);
    },
  });

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: y.get() }],
    // Changing a clip's radius on every drag frame repaints the full sheet in browsers.
    borderRadius: IS_WEB ? (y.get() > 0 ? radius.xl : 0) : interpolate(y.get(), [0, 80], [0, radius.xl], 'clamp'),
  }));

  const page = current ? (
    <Animated.ScrollView
      ref={scrollRef}
      bounces={false}
      overScrollMode="never"
      scrollEventThrottle={16}
      onScroll={scrollHandler}
      showsVerticalScrollIndicator={false}
      onLayout={(e) => setPageH(Math.round(e.nativeEvent.layout.height))}
      style={styles.scrollView}
      contentContainerStyle={styles.scrollContent}>
      <NowPlaying
        track={current}
        look={look}
        pageHeight={pageH}
        width={paneW}
        side={shape.short}
        twoPanes={twoPanes}
        onScrollToLyrics={() => {
          if (twoPanes) setPaneTab('lyrics');
          else scrollRef.current?.scrollTo({ y: pageH, animated: true });
        }}
      />
    </Animated.ScrollView>
  ) : null;

  return (
    <Animated.View ref={sheetRef} style={[styles.sheet, sheetStyle]}>
      <Backdrop uri={current?.artworkUri ?? null} look={look} split={shape.split} />
      {page ? (
        // The same views in every shape, so turning the screen keeps the page and its scroll.
        <View style={styles.columns}>
          <View style={twoPanes ? { width: paneW } : styles.scrollView}>
            {/* Web scrolls natively and closes via useWebPullToDismiss: the detector would block touch scrolling. */}
            {IS_WEB ? page : <GestureDetector gesture={gesture}>{page}</GestureDetector>}
          </View>
          {twoPanes ? <SidePane track={current!} tab={paneTab} onTab={setPaneTab} queue={<QueueList />} /> : null}
        </View>
      ) : (
        <GestureDetector gesture={pan}>
          <View style={styles.empty}>
            <EmptyState
              icon="musical-notes-outline"
              title="Nothing playing"
              message="Pick something from your library to start listening.">
              <IconButton icon="chevron-down" label="Close" variant="filled" onPress={dismiss} />
              <RoomIndicator />
              <RoomMenuEntry />
            </EmptyState>
          </View>
        </GestureDetector>
      )}
      {/* Over everything that scrolls: cover art, the Lyrics card and the rest slide under the clock otherwise. The
          band is the backdrop's own (art-tinted) top, not a flat dark slab over it. */}
      {page ? (
        <StatusBarScrim
          scrollY={scrollY}
          lazy
          surface={<Backdrop uri={current?.artworkUri ?? null} look={look} split={shape.split} />}
        />
      ) : null}
    </Animated.View>
  );
}

function NowPlaying({
  track,
  look,
  pageHeight: height,
  width,
  side,
  twoPanes,
  onScrollToLyrics,
}: {
  track: AppTrack;
  look: ReturnType<typeof usePlayerLook>;
  pageHeight: number;
  /** The width of the column the player is in. */
  width: number;
  /** A turned phone: the art on the left at full height, everything else in a column on the right. */
  side: boolean;
  twoPanes: boolean;
  onScrollToLyrics: () => void;
}) {
  const styles = useStyles();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { tablet } = useScreenShape();
  const silver = colors.silver;
  const { style } = look;
  const flat = style === 'flat';
  // The line being sung and the file's format: always in the new styles, an option in Classic.
  const extras = useThemePref().lyricLine || style !== 'classic';
  const windows = useSilverWindows();
  const isPlaying = usePlayer((s) => s.isPlaying);
  // The cards are below the first page: building them while the player slides up only slowed the slide.
  const settled = useTransitionSettled();
  const lite = useLite();
  const { lyrics } = useLyrics(track);
  usePrefetchLyrics(usePlayer((s) => s.queue[s.index + 1]));
  const withLyrics = hasLyrics(lyrics);

  // One layout for every song: the cover size, the title row and the lyrics hint's slot never depend on the
  // track, so skipping never moves anything (covers used to resize between songs with and without lyrics, and
  // jump while the next song's lyrics loaded).
  const isSmallScreen = height <= 740;
  // The cover fills the space left for it (the same for every song); until that is measured, a safe guess.
  const [box, setBox] = useState({ y: 0, h: 0 });
  const artBox = box.h;
  const gap = isSmallScreen ? space.sm : space.md;
  const padTop = insets.top + (side ? space.xxs : isSmallScreen ? space.xxs : space.xs);
  const padBottom = insets.bottom + (isSmallScreen ? space.sm : space.md);
  const padX = tablet ? Math.max(space.xl, readableMargin(width, TABLET_CONTROLS)) : space.xl;
  // Turned: the art's column, at the page's full usable height.
  const sideH = height - padTop - padBottom;
  const sideW = playerArtPane(width - insets.left - insets.right - space.md * 3, sideH, style === 'cassette' ? CASSETTE_ASPECT : 1);
  const sideLeft = insets.left + space.md;
  const coverW = side ? sideW : width - padX * 2;
  const coverH = side ? sideH : artBox;
  const art = side ? Math.min(sideW, sideH) : Math.min(width - padX * 2, artBox > 0 ? artBox - space.sm : height * (isSmallScreen ? 0.3 : 0.33));
  // Poster art runs from the top of the screen to a little under the title. A square cover takes only so much
  // stretching before its sides are lost; an upright poster of the user's own may run longer.
  // Never past two thirds of the page: a split screen or an unfolded phone can be short and wide despite the portrait lock.
  const posterH = Math.round(Math.min(height * 0.66, box.h ? Math.min(width * (look.ownArt ? 1.35 : 1.16), Math.max(width * 0.82, box.y + box.h + 64)) : width));

  const goArtist = () => {
    goBack();
    nav.artist(track.artistId, track.origin);
  };
  const goAlbum = () => {
    goBack();
    nav.album(track.albumId, track.origin);
  };

  return (
    <>
      {silver ? (
        <SilverPage track={track} height={height} width={width} side={side} withLyrics={withLyrics && !twoPanes} onScrollToLyrics={onScrollToLyrics} />
      ) : (
      <View
        style={[
          styles.firstPage,
          { paddingTop: padTop, paddingBottom: padBottom, gap, paddingHorizontal: padX },
          // Turned, the page may grow past the screen (a tiny split-screen window) rather than overlap the cards.
          side ? { minHeight: height, paddingLeft: sideLeft + sideW + space.md, paddingRight: insets.right + space.lg, gap: space.xxs } : { height },
        ]}>
        {style === 'poster' ? (
          side ? (
            <PosterArt uri={look.art} label={track.album || track.title} width={sideLeft + sideW} height={height} solidAt={height} fade="right" recyclingKey={track.key} />
          ) : (
            <PosterArt
              uri={look.art}
              label={track.album || track.title}
              width={width}
              height={posterH}
              solidAt={box.y + box.h + gap}
              fade={twoPanes ? 'both' : 'down'}
              recyclingKey={track.key}
            />
          )
        ) : null}

        <View style={styles.topBar}>
          <IconButton icon="chevron-down" label="Close player" size={28} onPress={dismiss} />
          <Pressable
            style={styles.topCenter}
            disabled={!track.album}
            onPress={goAlbum}
            accessibilityRole="button"
            accessibilityLabel={spokenLabel(`Album ${track.album}`)}>
            {/* Over the Poster's art the quieter grey would be lost. */}
            <Text variant="micro" color={style === 'poster' || look.palette ? colors.text : undefined}>
              {flat ? 'PLAYING FROM ALBUM' : 'NOW PLAYING'}
            </Text>
            <Text variant="caption" color={colors.text} numberOfLines={1} style={styles.bold}>
              {track.album || 'Single'}
            </Text>
            <CastLabel />
          </Pressable>
          <CastButton />
          <IconButton icon="ellipsis-horizontal" label="More options" onPress={() => openPlayerMenu(track)} />
        </View>

        <View
          style={[styles.artArea, side && [styles.sideArt, { left: sideLeft, top: padTop, width: sideW, height: sideH }]]}
          onLayout={(e) => setBox({ y: Math.floor(e.nativeEvent.layout.y), h: Math.floor(e.nativeEvent.layout.height) })}>
          {style === 'classic' ? <PulsingArtwork track={track} size={art} playing={isPlaying} /> : null}
          {flat && coverH > 0 ? (
            <View style={[styles.flatShadow, lite && styles.flat]}>
              <Artwork
                uri={track.artworkUri}
                label={track.album || track.title}
                size={side ? art - space.sm : Math.min(width - padX * 2, artBox - space.sm)}
                radius={radius.sm}
                recyclingKey={track.key}
                priority="high"
              />
            </View>
          ) : null}
          {style === 'vinyl' ? <VinylArt track={track} width={coverW} height={coverH} playing={isPlaying} /> : null}
          {style === 'cassette' ? <CassetteArt track={track} width={coverW} height={coverH} playing={isPlaying} /> : null}
        </View>

        <View style={styles.titleRow}>
          <View style={styles.titleText}>
            <RoomIndicator />
            <Text variant="title" numberOfLines={1} style={titleFont(look.font)}>
              {track.title}
            </Text>
            <Pressable
              onPress={goArtist}
              hitSlop={6}
              accessibilityRole="link"
              accessibilityLabel={`Artist ${track.artist}`}>
              <Text
                variant="body"
                color={colors.textSecondary}
                numberOfLines={1}
                style={styles.artist}>
                {track.artist}
              </Text>
            </Pressable>
          </View>
          <LikeButton track={track} size={28} />
        </View>

        <SeekBar key={track.key} fallbackDurationMs={track.durationMs} thin={flat} center={extras ? <QualityLabel track={track} /> : undefined} />

        <Transport flat={flat} compact={side} />

        {/* Always laid out (hidden without lyrics) so the screen doesn't shift when it comes and goes. */}
        <LyricSlot lyrics={lyrics} has={withLyrics && !twoPanes} line={extras} onScroll={onScrollToLyrics} />

        <View style={styles.bottomRow}>
          <DownloadButton track={track} size={flat ? 22 : 24} />
          <IconButton
            icon="add-circle-outline"
            label="Add to playlist"
            size={flat ? 22 : 26}
            onPress={() => showSheet(<PlaylistPicker tracks={[track]} />)}
          />
          <SleepTimerButton />
          <IconButton icon="list" label="Queue" size={flat ? 22 : 26} onPress={nav.queue} />
        </View>
      </View>
      )}

      <View
        style={[
          styles.cardsSection,
          windows && styles.cardsInWindows,
          {
            paddingBottom: insets.bottom + space.xxl,
          },
          (side || tablet) && {
            paddingLeft: Math.max(insets.left + space.lg, readableMargin(width, TABLET_CARDS)),
            paddingRight: Math.max((twoPanes ? 0 : insets.right) + space.lg, readableMargin(width, TABLET_CARDS)),
          },
        ]}>
        {settled ? (
          <>
            {/* Beside a tablet's player they are already in the side pane. */}
            {!twoPanes && withLyrics && lyrics ? <LyricsCard track={track} lyrics={lyrics} /> : null}
            {twoPanes ? null : <UpNextCard />}
            <ArtistCard track={track} />
            <FileInfoCard track={track} />
          </>
        ) : null}
      </View>
    </>
  );
}

function Backdrop({ uri: cover, look, split }: { uri: string | null; look: Look; split: boolean }) {
  const colors = useColors();
  const lite = useLite();
  const uri = lite ? null : cover;
  // Bare metal, no blurred cover.
  if (colors.silver) return <ThemeBackdrop still />;
  if (look.style !== 'classic') {
    // A flat page of the cover's color: no blurred copy to draw. Beside a column of poster art it stays the page color,
    // which the art fades into.
    const tint = split && look.style === 'poster' ? null : look.top;
    const top = tint ?? colors.bg;
    return (
      <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg }]} pointerEvents="none">
        {tint ? (
          <LinearGradient colors={[top, blend(top, colors.bg, 0.5), colors.bg]} locations={[0, 0.48, 0.86]} style={StyleSheet.absoluteFill} />
        ) : null}
      </View>
    );
  }
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <ArtworkBackdrop uri={uri} blurRadius={70} transition={300} />
      <LinearGradient
        colors={
          uri
            ? // Colors from the cover make a lighter page: a white cover needs more of it under the header to stay readable.
              [withAlpha(colors.bg, look.palette ? 0.65 : 0.45), withAlpha(colors.bg, 0.78), withAlpha(colors.bg, 0.96)]
            : [look.palette ? blend(colors.bg, colors.accent, 0.22) : colors.accentDeep, colors.bg, colors.bg]
        }
        locations={[0, 0.5, 1]}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

/**
 * The cover is laid out once at the largest size it can take on this screen and only ever
 * scaled with a transform. Animating width/height resized the native image view every frame,
 * which made expo-image re-decode (and blank) the cover while the player opened or skipped.
 */
function PulsingArtwork({
  track,
  size,
  playing,
}: {
  track: AppTrack;
  size: number;
  playing: boolean;
}) {
  const styles = useStyles();
  const lite = useLite();
  const { width, height } = useWindowDimensions();
  const base = Math.round(Math.max(size, Math.min(width - space.xl * 2, height * 0.4)));
  const pulse = useSharedValue(playing ? 1 : 0.86);
  const fit = useSharedValue(size / base);
  useEffect(() => {
    pulse.set(withSpring(playing ? 1 : 0.86, { damping: 15, stiffness: 140 }));
  }, [playing, pulse]);
  useEffect(() => {
    // Size only changes with the window (never per song), so no animation.
    fit.set(size / base);
  }, [size, base, fit]);
  const style = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.get() * fit.get() }],
    shadowOpacity: IS_WEB ? (playing ? 0.6 : 0.25) : interpolate(pulse.get(), [0.86, 1], [0.25, 0.6]),
  }));
  // Counter the fit scale so the on-screen corner radius stays radius.lg.
  const corner = (radius.lg * base) / size;
  return (
    <Animated.View
      style={[styles.artShadow, lite && styles.flat, { width: base, height: base, borderRadius: corner }, style]}>
      <Artwork
        uri={track.artworkUri}
        label={track.album || track.title}
        size={base}
        radius={corner}
        recyclingKey={track.key}
        priority="high"
      />
    </Animated.View>
  );
}

const REPEAT_ICON: Record<RepeatMode, { label: string; badge?: string }> = {
  off: { label: 'Repeat off' },
  all: { label: 'Repeat all' },
  one: { label: 'Repeat one', badge: '1' },
};

function Transport({ flat, compact }: { flat: boolean; compact: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  const { mode, label } = usePlayButton();
  const lite = useLite();
  const shuffle = usePlayer((s) => s.shuffle);
  const repeat = usePlayer((s) => s.repeat);

  return (
    <View style={styles.transport}>
      <IconButton
        icon="shuffle"
        label={shuffle ? 'Shuffle on' : 'Shuffle off'}
        size={24}
        color={shuffle ? colors.accentText : colors.textSecondary}
        haptic
        onPress={player.toggleShuffle}
      />
      <IconButton
        icon="play-skip-back"
        label="Previous"
        size={32}
        diameter={56}
        haptic
        onPress={player.previous}
      />
      <PressableScale
        accessibilityRole="button"
        // While loading or retrying the tap pauses (cancels the pending start), so the label says so.
        accessibilityLabel={label}
        accessibilityState={{ busy: mode === 'busy' }}
        // react-native-web drops accessibilityState.busy; aria-busy reaches the PWA's screen reader too.
        aria-busy={mode === 'busy' || undefined}
        activeScale={0.9}
        onPress={() => {
          haptics.press();
          player.togglePlay();
        }}
        style={[styles.playButton, compact && styles.playSmall, flat && styles.playWhite, lite && styles.flat]}>
        {/* Busy is the same Pause with a ring around the button's edge: tapping stops the load or a network retry. */}
        {mode === 'busy' && <BusyRing size={compact ? 54 : 70} color={flat ? colors.bg : colors.onAccent} />}
        <Icon name={mode === 'play' ? 'play' : 'pause'} size={compact ? 28 : 34} color={flat ? colors.bg : colors.onAccent} />
      </PressableScale>
      <IconButton
        icon="play-skip-forward"
        label="Next"
        size={32}
        diameter={56}
        haptic
        onPress={player.next}
      />
      <View>
        <IconButton
          icon="repeat"
          label={REPEAT_ICON[repeat].label}
          size={24}
          color={repeat === 'off' ? colors.textSecondary : colors.accentText}
          haptic
          onPress={player.cycleRepeat}
        />
        {REPEAT_ICON[repeat].badge ? (
          <View style={styles.repeatBadge} pointerEvents="none">
            <Text style={styles.repeatBadgeText}>{REPEAT_ICON[repeat].badge}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  sheet: { flex: 1, backgroundColor: colors.bg, overflow: 'hidden', ...webLayer },
  columns: { flex: 1, flexDirection: 'row' },
  scrollView: { flex: 1 },
  scrollContent: { flexGrow: 1 },
  empty: { flex: 1, justifyContent: 'center' },
  firstPage: { justifyContent: 'space-between' },
  sideArt: { position: 'absolute', flex: 0 },
  topBar: { flexDirection: 'row', alignItems: 'center', marginHorizontal: -space.md },
  topCenter: { flex: 1, alignItems: 'center', gap: 2 },
  bold: { fontWeight: '700' },
  // overflow visible: the art's layout box is its max size, scaled down to fit.
  artArea: { flex: 1, alignItems: 'center', justifyContent: 'center', overflow: 'visible' },
  artShadow: {
    ...webLayer,
    position: 'absolute',
    borderRadius: radius.lg,
    backgroundColor: colors.surface2,
    shadowColor: colors.black,
    shadowRadius: 30,
    shadowOffset: { width: 0, height: 18 },
    elevation: 20,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  titleText: { flex: 1, minWidth: 0, gap: 2 },
  artist: { fontSize: 17, lineHeight: 22 },
  transport: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  flat: { elevation: 0, shadowOpacity: 0 },
  flatShadow: {
    shadowColor: colors.black,
    shadowOpacity: 0.45,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 14 },
    elevation: 14,
    borderRadius: radius.sm,
  },
  playButton: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
    shadowColor: colors.accent,
    shadowOpacity: 0.45,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  playSmall: { width: 60, height: 60, borderRadius: 30 },
  playWhite: { backgroundColor: colors.text, shadowColor: colors.black, shadowOpacity: 0.35 },
  repeatBadge: {
    position: 'absolute',
    top: 6,
    right: 4,
    minWidth: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  repeatBadgeText: { color: colors.onAccent, fontSize: 9, lineHeight: 11, fontWeight: '800' },
  bottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: -space.md,
  },
  cardsInWindows: { paddingHorizontal: 0 },
  cardsSection: {
    paddingHorizontal: space.lg,
    paddingTop: space.lg,
    gap: space.lg,
  },
}));
