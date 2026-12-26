import { SearchTarget } from './SearchTarget';
import { LinearGradient } from 'expo-linear-gradient';
import { Platform, StyleSheet, View } from 'react-native';

import { setLite, setMascot, setNavStyle, setVibration, useLite, useMascot, useNavStyle, useVibration, type NavStyle } from '@/core';
import { navStyleShown } from '@/ui/chrome-geometry';
import { Icon } from '@/ui/components/Icon';
import { PressableScale } from '@/ui/components/PressableScale';
import { Text } from '@/ui/components/Text';
import { deckPalette } from '@/ui/deck-palette';
import { haptics } from '@/ui/haptics';
import { useIsWide } from '@/ui/layout';
import { isIosWeb } from '@/ui/platform';
import { makeStyles, metalOf, radius, space, useColors } from '@/ui/theme';
import { isTv } from '@/ui/tv/tv';
import { Section, ToggleRow } from './parts';

/** "Fewer effects" is for slow Android phones; the wide layout has no navigation style or mascot to set. */
export function useHasNavigationPage(): boolean {
  const wide = useIsWide();
  return !wide || Platform.OS === 'android';
}

/** How the app is navigated and how much it moves: the navigation style, effects, tiny Bled and vibration. */
export function NavigationSection() {
  const styles = useStyles();
  const lite = useLite();
  const shown = navStyleShown(useNavStyle(), lite);
  const mascot = useMascot();
  const vibration = useVibration();
  // The wide layout navigates from a sidebar; these only change the phone layout.
  const wide = useIsWide();
  // Expressive is its glass, which "Fewer effects" turns off.
  const options = NAV_STYLES.filter((n) => !(lite && n.id === 'expressive'));
  // Nothing can vibrate in Safari on iPhone and iPad, nor on a computer.
  const canVibrate = !isTv && (Platform.OS === 'android' || (!wide && !isIosWeb));
  return (
    <>
      {/* A TV navigates from its rail, with no mini player for Bled to sit on. */}
      {wide || isTv ? null : (
        <SearchTarget id="navigation-style">
          <View style={styles.navRow} accessibilityRole="radiogroup">
            {options.map((n) => (
              <NavStyleCard
                key={n.id}
                option={n}
                selected={n.id === shown}
                onPress={() => {
                  haptics.select();
                  setNavStyle(n.id);
                }}
              />
            ))}
          </View>
        </SearchTarget>
      )}
      <Section>
        {Platform.OS === 'android' ? (
          <ToggleRow
            setting="fewer-effects"
            caption={isTv ? 'For slower TVs: no blur, shadows or backdrops.' : undefined}
            value={lite}
            onChange={setLite}
          />
        ) : null}
        {wide || lite || isTv ? null : <ToggleRow setting="tiny-bled" value={mascot} onChange={setMascot} />}
        {canVibrate ? <ToggleRow setting="vibration" value={vibration} onChange={setVibration} /> : null}
      </Section>
    </>
  );
}

export const NAV_STYLES: readonly { id: NavStyle; name: string; hint: string }[] = [
  { id: 'classic', name: 'Classic', hint: 'A docked bar with labels.' },
  { id: 'floating', name: 'Floating', hint: 'Solid pills floating over your music.' },
  // On iPhone and iPad this one is Apple's Liquid Glass (ui/liquid.tsx).
  isIosWeb
    ? { id: 'expressive', name: 'Liquid Glass', hint: 'Clear glass over your music, like in iOS apps.' }
    : { id: 'expressive', name: 'Expressive', hint: 'Slim glass pills; the active tab shows its name.' },
  { id: 'deck', name: 'Deck', hint: 'A 2000s player: LCD, chrome buttons, green lamps.' },
];

/** A navigation style, drawn as the bottom edge of a phone showing it. */
function NavStyleCard({ option, selected, onPress }: { option: (typeof NAV_STYLES)[number]; selected: boolean; onPress(): void }) {
  const styles = useStyles();
  const colors = useColors();
  const { name } = option;
  const glass = option.id === 'expressive';
  const expressive = glass && !isIosWeb;
  const dots = (
    <>
      {expressive ? (
        // The active tab is a capsule holding its icon and its name; the others are bare icons.
        <View style={styles.navIndicator}>
          <View style={[styles.navDot, { backgroundColor: colors.text }]} />
          <View style={styles.navLabel} />
        </View>
      ) : (
        <View style={[styles.navDot, styles.navDotActive]} />
      )}
      <View style={styles.navDot} />
      <View style={styles.navDot} />
    </>
  );
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={`${name} navigation`}
      style={[styles.navCard, selected && { borderColor: colors.accent }]}>
      <View style={styles.navArt}>
        {glass ? <LinearGradient colors={[colors.accent, colors.accentDeep]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.navArtwork} /> : null}
        <View style={[styles.navLine, { width: '62%' }]} />
        <View style={[styles.navLine, { width: '44%' }]} />
        {option.id === 'classic' ? (
          <View style={styles.navDocked}>{dots}</View>
        ) : option.id === 'deck' ? (
          <DeckArt />
        ) : (
          <View style={[styles.navPill, glass && styles.navPillGlass, expressive && styles.navPillExpressive]}>{dots}</View>
        )}
      </View>
      <View style={styles.navFoot}>
        <View style={styles.navName}>
          <Text variant="bodyStrong" numberOfLines={1} style={styles.flex}>
            {name}
          </Text>
          {selected ? <Icon name="checkmark-circle" size={18} color={colors.accentText} /> : null}
        </View>
        <Text variant="caption" numberOfLines={3}>
          {option.hint}
        </Text>
      </View>
    </PressableScale>
  );
}

/** The Deck in miniature: title bar, LCD with a song line and an analyser, and the tab buttons with the first one lit. */
function DeckArt() {
  const styles = useStyles();
  const d = deckPalette(useColors());
  return (
    <View style={[styles.deck, { borderColor: d.edge, backgroundColor: d.m2 }]}>
      <View style={[styles.deckTitle, { backgroundColor: d.t2 }]} />
      <View style={[styles.deckLcd, { borderColor: d.edge, backgroundColor: d.l2 }]}>
        <View style={[styles.deckLine, { backgroundColor: d.lit }]} />
        {[7, 10, 6, 8, 4].map((h, i) => (
          <View key={i} style={{ width: 2, height: h, backgroundColor: d.lit }} />
        ))}
      </View>
      <View style={styles.deckTabs}>
        {[d.l2, d.m1, d.m1].map((c, i) => (
          <View key={i} style={[styles.deckTab, { borderColor: d.edge, backgroundColor: c }]} />
        ))}
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  flex: { flex: 1 },
  navRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  navCard: {
    flexGrow: 1,
    flexBasis: '40%',
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: colors.silver ? metalOf(colors).edge : colors.border,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  navArt: { height: 84, paddingTop: space.md, paddingHorizontal: space.md, gap: 6, backgroundColor: colors.bg },
  navArtwork: { position: 'absolute', right: -14, bottom: 6, width: 56, height: 56, borderRadius: radius.sm, opacity: 0.9 },
  navLine: { height: 6, borderRadius: 3, backgroundColor: colors.surface3 },
  navDocked: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 26,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    backgroundColor: colors.surface2,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderStrong,
  },
  navPill: {
    position: 'absolute',
    left: space.sm,
    right: space.sm,
    bottom: space.sm,
    height: 24,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    backgroundColor: colors.surface3,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  navPillGlass: {
    backgroundColor: colors.isLight ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.16)',
    borderColor: colors.isLight ? 'rgba(255,255,255,0.8)' : 'rgba(255,255,255,0.28)',
  },
  navPillExpressive: { left: space.lg, right: space.lg, bottom: 6, height: 22, borderRadius: 11, paddingHorizontal: 2 },
  navIndicator: { height: 18, paddingHorizontal: 6, borderRadius: 9, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.track },
  navLabel: { width: 18, height: 3, borderRadius: 2, backgroundColor: colors.text },
  deck: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 46, borderTopWidth: 1, borderTopLeftRadius: 5, borderTopRightRadius: 5, overflow: 'hidden' },
  deckTitle: { height: 5 },
  deckLcd: { height: 17, marginTop: 3, marginHorizontal: 5, borderWidth: 1, borderRadius: 3, flexDirection: 'row', alignItems: 'center', gap: 1, paddingHorizontal: 5 },
  deckLine: { flex: 1, height: 2, borderRadius: 1, marginRight: 14 },
  deckTabs: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 5 },
  deckTab: { flex: 1, height: 11, borderRadius: 6, borderWidth: 1 },
  navFoot: { paddingHorizontal: space.md, paddingVertical: space.sm, gap: 2 },
  navName: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  navDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.textTertiary },
  navDotActive: { width: 16, backgroundColor: colors.text },
}));
