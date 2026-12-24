import { LinearGradient } from 'expo-linear-gradient';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { setLite, setMascot, setNavStyle, setThemePref, updateUserTheme, useLite, useMascot, useNavStyle, useThemePref, type NavStyle, type UserTheme } from '@/core';
import { BACKDROPS } from '@/core/theme-pref';
import { Backdrop } from '@/ui/components/Backdrop';
import { Chip } from '@/ui/components/Chip';
import { ColorPickerSheet } from '@/ui/components/ColorPickerSheet';
import { Icon } from '@/ui/components/Icon';
import { PressableScale } from '@/ui/components/PressableScale';
import { PrimaryButton } from '@/ui/components/PrimaryButton';
import { ScreenHeader } from '@/ui/components/ScreenHeader';
import { Text } from '@/ui/components/Text';
import { openThemeActions, openThemeImport, promptSaveTheme } from '@/ui/components/ThemeSheets';
import { haptics } from '@/ui/haptics';
import { deckPalette } from '@/ui/deck-palette';
import { showSheet } from '@/ui/overlay';
import { useIsWide, useReadableColumn } from '@/ui/layout';
import { Section, ToggleRow } from '@/ui/settings/parts';
import { isIosWeb } from '@/ui/platform';
import {
  ACCENT_SWATCHES,
  BACKGROUND_SWATCHES,
  SWATCH_NAMES,
  cardEdge,
  LcdScope,
  makeStyles,
  metalOf,
  silverEdge,
  paletteFor,
  resolvePreset,
  radius,
  space,
  THEME_PRESETS,
  themeWarnings,
  useColors,
  type Backdrop as BackdropKind,
  type ThemePreset,
} from '@/ui/theme';

export default function AppearanceScreen() {
  const styles = useStyles();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const readable = useReadableColumn();
  const pref = useThemePref();
  const preset = resolvePreset(pref);
  // In the metal looks the accent is the color their LCDs are lit in.
  const metal = colors.silver;
  const accentName = metal ? 'Backlight' : 'Accent';
  const customized = pref.accent !== null || pref.background !== null || (pref.backdrop ?? null) !== null;
  const userThemes = pref.custom ?? [];
  const activeUserTheme = userThemes.find((t) => t.id === pref.preset) ?? null;
  const navStyle = useNavStyle();
  const mascot = useMascot();
  const lite = useLite();
  // The wide layout navigates from a sidebar; these styles only change the phone layout.
  const wide = useIsWide();

  const choosePreset = (p: ThemePreset) => {
    haptics.select();
    // A preset is a complete look; picking one drops custom colors layered on the previous one.
    setThemePref({ preset: p.id, accent: null, background: null, backdrop: null });
  };

  const pickBackdrop = (b: BackdropKind) => {
    haptics.select();
    // Choosing what the theme already has is "no custom backdrop", so the theme keeps its own.
    setThemePref({ backdrop: b === (preset.backdrop ?? 'none') ? null : b });
  };

  /** What is on screen right now (theme + tweaks), as a theme that can be saved. */
  const current = { bg: pref.background ?? preset.bg, accent: pref.accent ?? preset.accent, backdrop: colors.backdrop };

  const pickAccent = (hex: string | null) => {
    haptics.select();
    setThemePref({ accent: hex });
  };

  const pickBackground = (hex: string | null) => {
    haptics.select();
    setThemePref({ background: hex });
  };

  const pickColor = (kind: 'accent' | 'background', current: string, swatches: readonly string[], apply: (hex: string) => void) =>
    showSheet(
      <ColorPickerSheet
        title={kind === 'accent' ? `${accentName} color` : 'Background color'}
        initial={current}
        swatches={swatches}
        // The live preview and the notes are what the app would look like with this one pick, the other color as it is now.
        paletteFor={(hex) => paletteFor({ ...pref, [kind === 'accent' ? 'accent' : 'background']: hex })}
        warnings={(hex) => {
          const next = paletteFor({ ...pref, [kind === 'accent' ? 'accent' : 'background']: hex });
          // Metal buttons have a dark outline, so any backlight shows on them.
          if (next.silver) return [];
          return themeWarnings(kind === 'accent' ? next.bg : hex, next.accent);
        }}
        onApply={apply}
      />,
    );

  return (
    <View style={styles.root}>
      <Backdrop />
      <ScreenHeader title="Appearance" />
      <ScrollView contentContainerStyle={[styles.content, readable, { paddingBottom: insets.bottom + space.xxl }]}>
        {/* In the metal looks the card is one of their LCDs, so it shows the backlight. */}
        {colors.silver ? (
          <LcdScope>
            <Preview />
          </LcdScope>
        ) : (
          <Preview />
        )}

        <Text variant="micro" style={styles.label}>
          THEME
        </Text>
        <View style={styles.grid}>
          {THEME_PRESETS.map((p) => (
            <PresetCard key={p.id} preset={p} selected={p.id === pref.preset && !customized} onPress={() => choosePreset(p)} />
          ))}
        </View>

        <Text variant="micro" style={styles.label}>
          MY THEMES
        </Text>
        {userThemes.length ? (
          <View style={styles.grid}>
            {userThemes.map((t) => (
              <UserThemeCard
                key={t.id}
                theme={t}
                selected={t.id === pref.preset && !customized}
                onPress={() => choosePreset({ id: t.id, name: t.name, bg: t.bg, accent: t.accent })}
                onMenu={() => openThemeActions(t)}
              />
            ))}
          </View>
        ) : (
          <Text variant="caption">Pick colors below, then save your look here. Or import a theme someone shared.</Text>
        )}
        <View style={styles.themeButtons}>
          {activeUserTheme && customized ? (
            <PrimaryButton
              label={`Update “${activeUserTheme.name}”`}
              icon="checkmark"
              onPress={() => {
                haptics.success();
                updateUserTheme(activeUserTheme.id, current);
              }}
            />
          ) : null}
          {customized || !activeUserTheme ? (
            <PrimaryButton
              label={activeUserTheme ? 'Save as new theme' : 'Save as my theme'}
              icon="add-circle-outline"
              variant="surface"
              onPress={() => promptSaveTheme(current)}
            />
          ) : null}
          <PrimaryButton label="Import a theme" icon="clipboard-paste" variant="surface" onPress={openThemeImport} />
        </View>

        <Text variant="micro" style={styles.label}>
          {metal ? 'BACKLIGHT' : 'ACCENT'}
        </Text>
        <View style={styles.swatches}>
          <Swatch color={preset.accent} selected={pref.accent === null} label={`${accentName}: Theme default`} onPress={() => pickAccent(null)} badge="T" />
          {ACCENT_SWATCHES.filter((c) => c !== preset.accent).map((c) => (
            <Swatch key={c} color={c} selected={pref.accent === c} label={`${accentName}: ${SWATCH_NAMES[c] ?? c}`} onPress={() => pickAccent(c)} />
          ))}
          <CustomSwatch
            active={pref.accent !== null && !(ACCENT_SWATCHES as readonly string[]).includes(pref.accent)}
            color={pref.accent}
            label={`Custom ${accentName.toLowerCase()}`}
            onPress={() => pickColor('accent', pref.accent ?? colors.accent, ACCENT_SWATCHES, pickAccent)}
          />
        </View>
        {metal ? <Text variant="caption">Lights the LCDs, the title bars and the selected buttons.</Text> : null}

        <Text variant="micro" style={styles.label}>
          BACKGROUND
        </Text>
        <View style={styles.swatches}>
          <Swatch color={preset.bg} selected={pref.background === null} label="Background: Theme default" onPress={() => pickBackground(null)} badge="T" />
          {BACKGROUND_SWATCHES.filter((c) => c !== preset.bg).map((c) => (
            <Swatch key={c} color={c} selected={pref.background === c} label={`Background: ${SWATCH_NAMES[c] ?? c}`} onPress={() => pickBackground(c)} />
          ))}
          <CustomSwatch
            active={pref.background !== null && !(BACKGROUND_SWATCHES as readonly string[]).includes(pref.background)}
            color={pref.background}
            label="Custom background"
            onPress={() => pickColor('background', pref.background ?? colors.bg, BACKGROUND_SWATCHES, pickBackground)}
          />
        </View>
        <Text variant="caption">Surfaces, text and contrast are derived from the background, so any color stays readable.{metal ? ' Another background leaves the metal look.' : ''}</Text>

        <Text variant="micro" style={styles.label}>
          BACKDROP
        </Text>
        <View style={styles.chips} accessibilityRole="radiogroup">
          {BACKDROPS.map((b) => (
            <Chip key={b} label={BACKDROP_NAMES[b]} selected={colors.backdrop === b} onPress={() => pickBackdrop(b)} />
          ))}
        </View>

        {customized ? (
          <PrimaryButton
            label={`Reset to ${preset.name}`}
            icon="refresh-outline"
            variant="surface"
            onPress={() => {
              haptics.select();
              setThemePref({ accent: null, background: null, backdrop: null });
            }}
          />
        ) : null}

        {Platform.OS === 'android' ? (
          <Section title="Performance" icon="pulse">
            <ToggleRow title="Fewer effects" caption="For slower phones: no blur, shadows, backdrops or tiny Bled." value={lite} onChange={setLite} />
          </Section>
        ) : null}

        {wide ? null : (
          <>
            <Section title="Mascot" icon="heart-outline">
              <ToggleRow title="Tiny Bled" caption="Sits on the mini player, with any theme. Pick her up or poke her." value={mascot} onChange={setMascot} />
            </Section>
            <Text variant="micro" style={styles.label}>
              NAVIGATION
            </Text>
            <View style={styles.navRow} accessibilityRole="radiogroup">
              {NAV_STYLES.map((n) => (
                <NavStyleCard
                  key={n.id}
                  option={n}
                  selected={n.id === navStyle}
                  onPress={() => {
                    haptics.select();
                    setNavStyle(n.id);
                  }}
                />
              ))}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

/** A miniature of the app in the active palette: a track row and the mini player. */
function Preview() {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={styles.preview}>
      <Backdrop />
      <Text variant="heading">Good evening</Text>
      <View style={styles.previewRow}>
        <LinearGradient colors={[colors.accent, colors.accentDeep]} style={styles.previewArt} />
        <View style={styles.flex}>
          <Text variant="bodyStrong" color={colors.accentText} numberOfLines={1}>
            Now playing
          </Text>
          <Text variant="caption" numberOfLines={1}>
            Your favourite artist
          </Text>
        </View>
        <Icon name="heart" size={20} color={colors.accentText} />
      </View>
      <View style={styles.previewRow}>
        <View style={[styles.previewArt, { backgroundColor: colors.surface3 }]} />
        <View style={styles.flex}>
          <Text variant="bodyStrong" numberOfLines={1}>
            Up next
          </Text>
          <Text variant="caption" numberOfLines={1}>
            Another song
          </Text>
        </View>
        <Icon name="ellipsis-horizontal" size={20} color={colors.textSecondary} />
      </View>
      <View style={styles.previewMini}>
        <View style={styles.previewProgress}>
          <View style={styles.previewProgressFill} />
        </View>
        <View style={styles.previewMiniRow}>
          <LinearGradient colors={[colors.accent, colors.accentDeep]} style={styles.previewMiniArt} />
          <Text variant="bodyStrong" style={styles.flex} numberOfLines={1}>
            Blednify
          </Text>
          <View style={styles.previewPlay}>
            <Icon name="play" size={16} color={colors.onAccent} />
          </View>
        </View>
      </View>
    </View>
  );
}

const BACKDROP_NAMES: Record<BackdropKind, string> = { none: 'None', stars: 'Stars', night: 'Night sky', glow: 'Glow', metal: 'Metal' };

const NAV_STYLES: readonly { id: NavStyle; name: string; hint: string }[] = [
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

function PresetCard({ preset, selected, onPress }: { preset: ThemePreset; selected: boolean; onPress(): void }) {
  const styles = useStyles();
  const colors = useColors();
  const p = paletteFor({ preset: preset.id, accent: null, background: null });
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={preset.name}
      style={[styles.presetCard, selected && { borderColor: colors.accent }]}
    >
      <View style={[styles.presetSwatch, { backgroundColor: p.bg }]}>
        {preset.backdrop === 'stars' || preset.backdrop === 'night' ? <Icon name="sparkles" size={14} color={p.accent} /> : null}
        <View style={[styles.presetBar, { backgroundColor: p.surface2, width: '70%' }]} />
        <View style={[styles.presetBar, { backgroundColor: p.surface3, width: '45%' }]} />
        <View style={[styles.presetDot, { backgroundColor: p.accent }]} />
      </View>
      <View style={styles.presetFoot}>
        <Text variant="bodyStrong" numberOfLines={1} style={styles.flex}>
          {preset.name}
        </Text>
        {selected ? <Icon name="checkmark-circle" size={18} color={colors.accentText} /> : null}
      </View>
    </PressableScale>
  );
}

function UserThemeCard({ theme, selected, onPress, onMenu }: { theme: UserTheme; selected: boolean; onPress(): void; onMenu(): void }) {
  const styles = useStyles();
  const colors = useColors();
  const p = paletteFor({ preset: theme.id, accent: null, background: null, custom: [theme] });
  return (
    <View style={[styles.presetCard, { borderColor: selected ? colors.accent : colors.silver ? metalOf(colors).edge : colors.borderStrong }]}>
      <PressableScale onPress={onPress} accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={theme.name}>
        {/* A hairline keeps the swatch visible when the saved theme's background equals the screen's. */}
        <View style={[styles.presetSwatch, { backgroundColor: p.bg }]}>
          {theme.backdrop === 'stars' || theme.backdrop === 'night' ? <Icon name="sparkles" size={14} color={p.accent} /> : null}
          <View style={[styles.presetBar, { backgroundColor: p.surface2, width: '70%' }]} />
          <View style={[styles.presetBar, { backgroundColor: p.surface3, width: '45%' }]} />
          <View style={[styles.presetDot, { backgroundColor: p.accent }]} />
        </View>
        <View style={[styles.presetFoot, styles.userFoot]}>
          <Text variant="bodyStrong" numberOfLines={1} style={styles.flex}>
            {theme.name}
          </Text>
          {selected ? <Icon name="checkmark-circle" size={18} color={colors.accentText} /> : null}
        </View>
      </PressableScale>
      <PressableScale onPress={onMenu} accessibilityRole="button" accessibilityLabel={`${theme.name} options`} hitSlop={6} style={styles.menuButton}>
        <Icon name="ellipsis-horizontal" size={18} color={colors.textSecondary} />
      </PressableScale>
    </View>
  );
}

function Swatch({
  color,
  selected,
  label,
  onPress,
  badge,
}: {
  color: string;
  selected: boolean;
  label: string;
  onPress(): void;
  badge?: string;
}) {
  const styles = useStyles();
  const colors = useColors();
  const p = paletteFor({ preset: 'blednify', accent: color, background: null });
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      style={[styles.swatchRing, selected && { borderColor: colors.accent }]}
    >
      <View style={[styles.swatch, { backgroundColor: color }]}>
        {selected ? <Icon name="checkmark" size={16} color={p.onAccent} /> : badge ? <Text variant="micro" color={p.onAccent}>{badge}</Text> : null}
      </View>
    </PressableScale>
  );
}

function CustomSwatch({ active, color, label, onPress }: { active: boolean; color: string | null; label: string; onPress(): void }) {
  const styles = useStyles();
  const colors = useColors();
  // The swatch is filled with the picked color, so its icon needs ink that reads on that color, not the accent's.
  const ink = active && color ? paletteFor({ preset: 'blednify', accent: color, background: null }).onAccent : colors.text;
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[styles.swatchRing, active && { borderColor: colors.accent }]}
    >
      <View style={[styles.swatch, styles.customSwatch, active && color ? { backgroundColor: color } : null]}>
        <Icon name="color-palette-outline" size={16} color={ink} />
      </View>
    </PressableScale>
  );
}

const SWATCH = 36;

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  content: { paddingHorizontal: space.lg, paddingTop: space.sm, gap: space.md },
  label: { marginTop: space.md },
  preview: {
    borderRadius: radius.lg,
    backgroundColor: colors.bg,
    ...cardEdge(colors),
    ...silverEdge(colors),
    padding: space.lg,
    gap: space.md,
    overflow: 'hidden',
  },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  previewArt: { width: 44, height: 44, borderRadius: radius.sm },
  previewMini: { borderRadius: radius.md, backgroundColor: colors.surface2, overflow: 'hidden' },
  previewProgress: { height: 2, backgroundColor: colors.track },
  previewProgressFill: { height: 2, width: '38%', backgroundColor: colors.accent },
  previewMiniRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.sm },
  previewMiniArt: { width: 36, height: 36, borderRadius: 6 },
  previewPlay: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  presetCard: {
    width: '47.5%',
    flexGrow: 1,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: colors.silver ? metalOf(colors).edge : colors.border,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  presetSwatch: { height: 76, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderStrong, padding: space.md, gap: 6, justifyContent: 'flex-end' },
  presetBar: { height: 8, borderRadius: 4 },
  presetDot: { position: 'absolute', right: space.md, top: space.md, width: 16, height: 16, borderRadius: 8 },
  presetFoot: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.md, paddingVertical: space.sm },
  userFoot: { paddingRight: 40 },
  menuButton: { position: 'absolute', right: 0, bottom: 0, width: 40, height: 38, alignItems: 'center', justifyContent: 'center' },
  themeButtons: { gap: space.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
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
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  swatchRing: { padding: 3, borderRadius: SWATCH, borderWidth: 2, borderColor: 'transparent' },
  swatch: {
    width: SWATCH,
    height: SWATCH,
    borderRadius: SWATCH / 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  customSwatch: { backgroundColor: colors.surface2 },
}));
