import { SearchTarget, SettingsTargetScroll } from '@/ui/settings/SearchTarget';
import { setting } from '@/ui/settings/registry-pure';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { setThemePref, updateUserTheme, useLite, useThemePref, type UserTheme, setLanguagePref, useLanguagePref } from '@/core';
import { BACKDROPS } from '@/core/theme-pref';
import { Backdrop } from '@/ui/components/Backdrop';
import { Chip } from '@/ui/components/Chip';
import { ColorPickerSheet } from '@/ui/components/ColorPickerSheet';
import { Icon } from '@/ui/components/Icon';
import { PlayerStyleOptions } from '@/ui/components/player/StylePicker';
import { PressableScale } from '@/ui/components/PressableScale';
import { PrimaryButton } from '@/ui/components/PrimaryButton';
import { ScreenHeader } from '@/ui/components/ScreenHeader';
import { Text } from '@/ui/components/Text';
import { openThemeActions, openThemeImport, promptSaveTheme } from '@/ui/components/ThemeSheets';
import { haptics } from '@/ui/haptics';
import { showSheet } from '@/ui/overlay';
import { useReadableColumn } from '@/ui/layout';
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
  themeLabel,
  radius,
  space,
  THEME_PRESETS,
  themeWarnings,
  useColors,
  type Backdrop as BackdropKind,
  type ThemePreset,
} from '@/ui/theme';
import { LANGUAGES, t, msg } from '@/i18n';

export default function AppearanceScreen() {
  const styles = useStyles();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const readable = useReadableColumn();
  const pref = useThemePref();
  const preset = resolvePreset(pref);
  // In the metal looks the accent is the color their LCDs are lit in.
  const metal = colors.silver;
  const accentName = metal ? msg('Backlight') : msg('Accent');
  const customized = pref.accent !== null || pref.background !== null || (pref.backdrop ?? null) !== null;
  const userThemes = pref.custom ?? [];
  const activeUserTheme = userThemes.find((t) => t.id === pref.preset) ?? null;
  const lite = useLite();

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
        title={kind === 'accent' ? metal ? t('Backlight color') : t('Accent color') : t('Background color')}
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
      <ScreenHeader title={setting('appearance').title} />
      <SettingsTargetScroll contentContainerStyle={[styles.content, readable, { paddingBottom: insets.bottom + space.xxl }]}>
        <SearchTarget id="appearance">
        {/* In the metal looks the card is one of their LCDs, so it shows the backlight. */}
        {colors.silver ? (
          <LcdScope>
            <Preview />
          </LcdScope>
        ) : (
          <Preview />
        )}
        </SearchTarget>
        <LanguageOptions />
        <SearchTarget id="player-style"><Text variant="micro" style={styles.label}>
          {setting('player-style').title.toUpperCase()}
        </Text>
        </SearchTarget>
        <PlayerStyleOptions />
        <SearchTarget id="theme">
          <Text variant="micro" style={styles.label}>
            {setting('theme').title.toUpperCase()}
          </Text>
        </SearchTarget>
        <View style={styles.grid}>
          {THEME_PRESETS.map((p) => (
            <PresetCard key={p.id} preset={p} selected={p.id === pref.preset && !customized} onPress={() => choosePreset(p)} />
          ))}
        </View>

        <SearchTarget id="accent">
          <Text variant="micro" style={styles.label}>
            {metal ? t('BACKLIGHT') : setting('accent').title.toUpperCase()}
          </Text>
        </SearchTarget>
        <View style={styles.swatches}>
          <Swatch color={preset.accent} selected={pref.accent === null} label={metal ? t('Backlight: Theme default') : t('Accent: Theme default')} onPress={() => pickAccent(null)} badge="T" />
          {ACCENT_SWATCHES.filter((c) => c !== preset.accent).map((c) => (
            <Swatch key={c} color={c} selected={pref.accent === c} label={`${t(accentName)}: ${t(SWATCH_NAMES[c] ?? c)}`} onPress={() => pickAccent(c)} />
          ))}
          <CustomSwatch
            active={pref.accent !== null && !(ACCENT_SWATCHES as readonly string[]).includes(pref.accent)}
            color={pref.accent}
            label={metal ? t('Custom backlight') : t('Custom accent')}
            onPress={() => pickColor('accent', pref.accent ?? colors.accent, ACCENT_SWATCHES, pickAccent)}
          />
        </View>
        {metal ? <Text variant="caption">{t('Lights the LCDs, the title bars and the selected buttons.')}</Text> : null}

        <SearchTarget id="background">
          <Text variant="micro" style={styles.label}>
            {setting('background').title.toUpperCase()}
          </Text>
        </SearchTarget>
        <View style={styles.swatches}>
          <Swatch color={preset.bg} selected={pref.background === null} label={t('Background: Theme default')} onPress={() => pickBackground(null)} badge="T" />
          {BACKGROUND_SWATCHES.filter((c) => c !== preset.bg).map((c) => (
            <Swatch key={c} color={c} selected={pref.background === c} label={t('Background: {color}', { color: t(SWATCH_NAMES[c] ?? c) })} onPress={() => pickBackground(c)} />
          ))}
          <CustomSwatch
            active={pref.background !== null && !(BACKGROUND_SWATCHES as readonly string[]).includes(pref.background)}
            color={pref.background}
            label={t('Custom background')}
            onPress={() => pickColor('background', pref.background ?? colors.bg, BACKGROUND_SWATCHES, pickBackground)}
          />
        </View>
        <Text variant="caption">{t('Surfaces, text and contrast are derived from the background, so any color stays readable.')}{metal ? t(' Another background leaves the metal look.') : ''}</Text>

        {/* "Fewer effects" draws no backdrops, so there is nothing to pick. */}
        {lite ? null : (
          <>
            <SearchTarget id="backdrop">
              <Text variant="micro" style={styles.label}>
                {setting('backdrop').title.toUpperCase()}
              </Text>
            </SearchTarget>
            <View style={styles.chips} accessibilityRole="radiogroup">
              {BACKDROPS.map((b) => (
                <Chip key={b} label={t(BACKDROP_NAMES[b])} selected={colors.backdrop === b} onPress={() => pickBackdrop(b)} />
              ))}
            </View>
          </>
        )}

        {customized ? (
          <PrimaryButton
            label={t('Reset to {name}', { name: themeLabel(preset) })}
            icon="refresh-outline"
            variant="surface"
            onPress={() => {
              haptics.select();
              setThemePref({ accent: null, background: null, backdrop: null });
            }}
          />
        ) : null}

        <SearchTarget id="my-themes">
          <Text variant="micro" style={styles.label}>
            {setting('my-themes').title.toUpperCase()}
          </Text>
        </SearchTarget>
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
          <Text variant="caption">{t('Pick colors above, then save your look here. Or import a theme someone shared.')}</Text>
        )}
        <View style={styles.themeButtons}>
          {activeUserTheme && customized ? (
            <PrimaryButton
              label={t('Update “{name}”', { name: activeUserTheme.name })}
              icon="checkmark"
              onPress={() => {
                haptics.success();
                updateUserTheme(activeUserTheme.id, current);
              }}
            />
          ) : null}
          {customized || !activeUserTheme ? (
            <PrimaryButton
              label={activeUserTheme ? t('Save as new theme') : t('Save as my theme')}
              icon="add-circle-outline"
              variant="surface"
              onPress={() => promptSaveTheme(current)}
            />
          ) : null}
          <PrimaryButton label={t('Import a theme')} icon="clipboard-paste" variant="surface" onPress={openThemeImport} />
        </View>
      </SettingsTargetScroll>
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
      <Text variant="heading">{t('Good evening')}</Text>
      <View style={styles.previewRow}>
        <LinearGradient colors={[colors.accent, colors.accentDeep]} style={styles.previewArt} />
        <View style={styles.flex}>
          <Text variant="bodyStrong" color={colors.accentText} numberOfLines={1}>
            {t('Now playing')}
          </Text>
          <Text variant="caption" numberOfLines={1}>
            {t('Your favourite artist')}
          </Text>
        </View>
        <Icon name="heart" size={20} color={colors.accentText} />
      </View>
      <View style={styles.previewRow}>
        <View style={[styles.previewArt, { backgroundColor: colors.surface3 }]} />
        <View style={styles.flex}>
          <Text variant="bodyStrong" numberOfLines={1}>
            {t('Up next')}
          </Text>
          <Text variant="caption" numberOfLines={1}>
            {t('Another song')}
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

/** The interface's language; System follows the device. */
function LanguageOptions() {
  const styles = useStyles();
  const pref = useLanguagePref();
  const options = [{ code: 'system', name: t('System') }, ...LANGUAGES];
  return (
    <SearchTarget id="language">
      <Text variant="micro" style={styles.label}>
        {setting('language').title.toUpperCase()}
      </Text>
      <View style={styles.chips} accessibilityRole="radiogroup">
        {options.map((o) => (
          <Chip
            key={o.code}
            label={o.name}
            selected={pref === o.code}
            onPress={() => {
              haptics.select();
              setLanguagePref(o.code);
            }}
          />
        ))}
      </View>
      <Text variant="caption" style={styles.languageHint}>{setting('language').caption}</Text>
    </SearchTarget>
  );
}

const BACKDROP_NAMES: Record<BackdropKind, string> = { none: msg('None'), stars: msg('Stars'), night: msg('Night sky'), glow: msg('Glow'), metal: msg('Metal') };

function PresetCard({ preset, selected, onPress }: { preset: ThemePreset; selected: boolean; onPress(): void }) {
  const styles = useStyles();
  const colors = useColors();
  const p = paletteFor({ preset: preset.id, accent: null, background: null });
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={themeLabel(preset)}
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
          {themeLabel(preset)}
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
      <PressableScale onPress={onMenu} accessibilityRole="button" accessibilityLabel={t('{name} options', { name: theme.name })} hitSlop={6} style={styles.menuButton}>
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
  languageHint: { marginTop: space.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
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
