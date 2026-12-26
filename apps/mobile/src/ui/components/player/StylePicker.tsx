import { SearchTarget } from '@/ui/settings/SearchTarget';
import { setting } from '@/ui/settings/registry-pure';
/**
 * Picking the player style: small live previews drawn from the current song (or a sample), the cover-color choice and,
 * for Classic, the lyric line. Used by Settings → Theme and colors and by the player's own menu.
 */
import { LinearGradient } from 'expo-linear-gradient';
import { useRef } from 'react';
import { ScrollView, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  coverColorsFor,
  fitAccent,
  fitGround,
  PLAYER_STYLE_NAMES,
  PLAYER_STYLES,
  setThemePref,
  useCoverColors,
  usePlayer,
  useThemePref,
  type CoverColorsMode,
  type PlayerStyle,
} from '@/core';

import { haptics } from '../../haptics';
import { blend, gradientFor, makeStyles, radius, space, useColors, withAlpha } from '../../theme';
import { ToggleRow } from '../../settings/parts';
import { showSheet } from '../../overlay';
import { SheetHeader, SheetScrollView } from '../ActionSheet';
import { Artwork } from '../Artwork';
import { Icon } from '../Icon';
import { PressableScale } from '../PressableScale';
import { Segmented } from '../Segmented';
import { Text } from '../Text';
import { msg, t, tx } from '@/i18n';

const CAPTIONS: Record<PlayerStyle, string> = {
  classic: msg('The cover on a soft blur of itself.'),
  poster: msg('The cover fills the top and melts into its own color. Albums too: open one and use its menu to give it your own poster.'),
  flat: msg('A color fading to black, a square cover and a white play button.'),
  vinyl: msg('A spinning record with the cover as its label.'),
  cassette: msg('A tape that winds across as the song plays.'),
};

const COLOR_MODES: readonly { value: CoverColorsMode; label: string }[] = [
  { value: 'off', label: msg('Off') },
  { value: 'player', label: msg('Player') },
  { value: 'all', label: msg('Player and album') },
];

/** The player's menu entry: the choices in a sheet, applied behind it at once. */
/** "Flat" is also an equalizer curve, so the player style has its own translation. */
const styleName = (style: PlayerStyle) => (style === 'flat' ? tx('player style', 'Flat') : t(PLAYER_STYLE_NAMES[style]));

export function openPlayerStyle() {
  showSheet(<PlayerStyleSheet />);
}

function PlayerStyleSheet() {
  const styles = useStyles();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  return (
    <View>
      <SheetHeader title={t('Player style')} />
      <SheetScrollView style={{ maxHeight: height * 0.86 - 96 - insets.bottom }} contentContainerStyle={styles.sheet}>
        <PlayerStyleOptions />
      </SheetScrollView>
    </View>
  );
}

export function PlayerStyleOptions() {
  const styles = useStyles();
  const colors = useColors();
  const pref = useThemePref();
  const chosen = pref.playerStyle ?? 'classic';
  const current = usePlayer((s) => s.current);
  // The row opens with the chosen style in sight; after that it stays where the user scrolled it.
  const row = useRef<ScrollViewInstance>(null);
  const placed = useRef(false);
  const showChosen = () => {
    if (placed.current) return;
    placed.current = true;
    row.current?.scrollTo({ x: Math.max(0, PLAYER_STYLES.indexOf(chosen) - 2) * (ITEM + space.sm), animated: false });
  };
  return (
    <View style={styles.options}>
      <ScrollView
        ref={row}
        onContentSizeChange={showChosen}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
        accessibilityRole="radiogroup">
        {PLAYER_STYLES.map((style) => (
          <PressableScale
            key={style}
            accessibilityRole="radio"
            accessibilityState={{ selected: chosen === style }}
            aria-checked={chosen === style}
            accessibilityLabel={styleName(style)}
            onPress={() => {
              haptics.select();
              // Classic is the default: stored as nothing.
              setThemePref({ playerStyle: style === 'classic' ? undefined : style });
            }}
            style={styles.item}>
            <View style={[styles.ring, chosen === style && { borderColor: colors.accent }]}>
              <StylePreview
                style={style}
                uri={current?.artworkUri ?? null}
                label={current?.album || current?.title || t('Blednify')}
                colored={coverColorsFor({ playerStyle: style, coverColors: pref.coverColors }) !== 'off'}
              />
            </View>
            <Text variant="caption" color={chosen === style ? colors.text : colors.textSecondary} style={chosen === style ? styles.bold : undefined}>
              {styleName(style)}
            </Text>
          </PressableScale>
        ))}
      </ScrollView>
      <Text variant="caption">{colors.silver ? t('The metal themes keep their own player. Your pick applies when you switch back.') : t(CAPTIONS[chosen])}</Text>
      {colors.silver ? null : (
        <>
          <SearchTarget id="cover-colors">
            <View style={styles.coverColors}>
              <Text variant="bodyStrong">{setting('cover-colors').title}</Text>
              <Segmented
                label={setting('cover-colors').title}
                options={COLOR_MODES}
                value={coverColorsFor(pref)}
                onChange={(coverColors) => setThemePref({ coverColors })}
              />
            </View>
          </SearchTarget>
          {chosen === 'classic' ? (
            <ToggleRow
              setting="lyric-line"
              value={!!pref.lyricLine}
              onChange={(lyricLine) => setThemePref({ lyricLine })}
            />
          ) : null}
        </>
      )}
    </View>
  );
}

const W = 84;
const H = 156;
/** A preview with its selection ring. */
const ITEM = W + 8;

/** A thumbnail of one style's player, drawn with the song's own cover and colors. */
function StylePreview({ style, uri, label, colored }: { style: PlayerStyle; uri: string | null; label: string; colored: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  const cover = useCoverColors(uri, colored);
  const [hash] = gradientFor(label);
  // The player is dark in every theme.
  const base = colors.isLight ? '#0A0A0C' : colors.bg;
  const main = colored ? (cover?.main ?? hash) : colors.accentDeep;
  const ground =
    style === 'flat' || !colored ? base : fitGround(style === 'poster' ? (cover?.edge ?? hash) : main, { ratio: style === 'classic' ? 11 : 10 });
  const accent = fitAccent(colored ? (cover ? (cover.accents[0] ?? '#F5F5F7') : hash) : colors.accent, ground, 3);
  const top = style === 'flat' || (colored && (style === 'vinyl' || style === 'cassette')) ? fitGround(main, { ratio: 5.5 }) : ground;
  const ink = '#F5F5F7';

  const art = (size: number, r: number) => <Artwork uri={uri} label={label} size={size} radius={r} />;
  const bar = (width: number, left = false, alpha = 0.95) => (
    <View style={{ width, height: 4, borderRadius: 2, backgroundColor: withAlpha(ink, alpha), alignSelf: left ? 'flex-start' : 'center' }} />
  );

  return (
    <View style={[styles.preview, { backgroundColor: ground }]}>
      <LinearGradient colors={[top, ground]} locations={[0, style === 'flat' ? 0.85 : 0.7]} style={styles.fill} />
      {style === 'classic' && !colored ? <LinearGradient colors={[blend(base, hash, 0.45), base]} style={styles.fill} /> : null}
      {style === 'poster' ? (
        <View style={styles.posterArt}>
          {art(W, 0)}
          <LinearGradient colors={[withAlpha(ground, 0), ground]} locations={[0.45, 1]} style={styles.fill} />
        </View>
      ) : null}
      <View style={styles.hero}>
        {style === 'classic' ? <View style={styles.shadowed}>{art(56, 8)}</View> : null}
        {style === 'flat' ? art(66, 3) : null}
        {style === 'vinyl' ? (
          <View style={styles.disc}>
            <View style={styles.groove} />
            {art(30, 15)}
            <View style={styles.tone} />
          </View>
        ) : null}
        {style === 'cassette' ? (
          <View style={styles.tape}>
            {art(64, 3)}
            <View style={styles.tapeWindow}>
              <View style={styles.tapeReel} />
              <View style={styles.tapeReel} />
            </View>
          </View>
        ) : null}
      </View>
      <View style={styles.lines}>
        {style === 'flat' ? (
          <View style={styles.flatTitle}>
            <View style={styles.flatText}>
              {bar(40, true)}
              {bar(26, true, 0.55)}
            </View>
            <Icon name="heart" size={10} color={accent} />
          </View>
        ) : (
          <>
            {bar(44)}
            {bar(28, false, 0.55)}
          </>
        )}
        <View style={[styles.track, { backgroundColor: withAlpha(ink, 0.25), height: style === 'flat' ? 2 : 3 }]}>
          <View style={{ width: '40%', height: '100%', borderRadius: 2, backgroundColor: ink }} />
        </View>
        <View style={styles.buttons}>
          <Icon name="play-skip-back" size={10} color={ink} />
          <View style={[styles.play, { backgroundColor: style === 'flat' ? ink : accent }]}>
            <Icon name="play" size={10} color={style === 'flat' || fitAccent(accent, '#FFFFFF', 3) !== accent ? '#0A0A0C' : '#FFFFFF'} />
          </View>
          <Icon name="play-skip-forward" size={10} color={ink} />
        </View>
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  sheet: { paddingHorizontal: space.lg, paddingBottom: space.md },
  options: { gap: space.md },
  coverColors: { gap: space.md },
  row: { gap: space.sm },
  item: { alignItems: 'center', gap: space.xs },
  ring: { borderRadius: radius.md + 4, borderWidth: 2, borderColor: 'transparent', padding: 2 },
  bold: { fontWeight: '700' },
  preview: { width: W, height: H, borderRadius: radius.md, overflow: 'hidden', borderWidth: 1, borderColor: colors.borderStrong },
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  posterArt: { position: 'absolute', top: 0, left: 0, width: W, height: 100 },
  hero: { height: 88, alignItems: 'center', justifyContent: 'flex-end' },
  shadowed: { shadowColor: colors.black, shadowOpacity: 0.5, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 6 },
  disc: {
    width: 70,
    height: 70,
    borderRadius: 35,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.black,
    borderWidth: 1,
    borderColor: withAlpha(colors.white, 0.2),
  },
  groove: { position: 'absolute', width: 52, height: 52, borderRadius: 26, borderWidth: 1, borderColor: withAlpha(colors.white, 0.14) },
  tone: { position: 'absolute', right: 3, top: -2, width: 3, height: 44, borderRadius: 2, backgroundColor: blend(colors.white, colors.black, 0.15), transform: [{ rotate: '22deg' }] },
  tape: {
    width: 72,
    height: 52,
    borderRadius: 6,
    alignItems: 'center',
    paddingTop: 3,
    overflow: 'hidden',
    backgroundColor: blend(colors.black, colors.white, 0.22),
  },
  tapeWindow: {
    position: 'absolute',
    top: 16,
    width: 48,
    height: 18,
    borderRadius: 9,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 3,
    backgroundColor: colors.black,
  },
  tapeReel: { width: 12, height: 12, borderRadius: 6, borderWidth: 3, borderColor: colors.white },
  lines: { flex: 1, paddingHorizontal: space.sm, justifyContent: 'center', gap: 5 },
  flatTitle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  flatText: { gap: 3 },
  track: { borderRadius: 2, marginTop: 3 },
  buttons: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.xs, marginTop: 2 },
  play: { width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
}));
