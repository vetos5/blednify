import { useState } from 'react';
import { Platform, Share, TextInput, View } from 'react-native';

import { addUserTheme, deleteUserTheme, setThemePref, themeStore, updateUserTheme, type UserTheme } from '@/core';
import { MAX_THEME_NAME, MAX_USER_THEMES, decodeThemeCode, encodeThemeCode, nextThemeName, type ThemeDraft } from '@/core/theme-pref';

import { haptics } from '../haptics';
import { closeSheet, showSheet, showToast } from '../overlay';
import { makeStyles, paletteFor, radius, space, useColors } from '../theme';
import { SheetAction, SheetHeader } from './ActionSheet';
import { confirm } from './ConfirmSheet';
import { PromptSheet } from './PromptSheet';
import { PrimaryButton } from './PrimaryButton';
import { Text } from './Text';
import { ThemePreview } from './ThemePreview';
import { t } from '@/i18n';

const canCopy = Platform.OS === 'web' && typeof navigator !== 'undefined' && !!navigator.clipboard;

/** The palette of a theme that is not (yet) the saved or active one. */
const paletteOfDraft = (t: ThemeDraft) => paletteFor({ preset: 'draft', accent: t.accent, background: t.bg, backdrop: t.backdrop });

const validName = (name: string) => (name.length > MAX_THEME_NAME ? t('Keep the name to {n} characters or fewer.', { n: MAX_THEME_NAME }) : null);

/** Asks for a name, then saves `draft` as a new theme and switches to it. */
export function promptSaveTheme(draft: Omit<ThemeDraft, 'name'>) {
  const taken = themeStore.getState().custom ?? [];
  if (taken.length >= MAX_USER_THEMES) {
    showToast(t('You can keep up to {n} themes. Delete one first.', { n: MAX_USER_THEMES }), 'error');
    return;
  }
  showSheet(
    <PromptSheet
      title={t('Name your theme')}
      initialValue={nextThemeName(taken)}
      validate={validName}
      submitLabel={t("Save theme")}
      onSubmit={(name) => {
        const saved = addUserTheme({ ...draft, name });
        if (saved) {
          haptics.success();
          showToast(t('Saved “{name}”', { name: saved.name }), 'success');
        }
      }}
    />,
  );
}

/** Rename / share / delete for one saved theme. */
export function openThemeActions(theme: UserTheme) {
  showSheet(<ThemeActions theme={theme} />);
}

function ThemeActions({ theme }: { theme: UserTheme }) {
  return (
    <View>
      <SheetHeader title={theme.name} subtitle={t('Your theme')} />
      <SheetAction
        icon="pencil-outline"
        label={t(t('Rename'))}
        onPress={() =>
          showSheet(
            <PromptSheet
              title={t('Rename theme')}
              initialValue={theme.name}
              validate={validName}
              submitLabel={t('Rename')}
              onSubmit={(name) => updateUserTheme(theme.id, { name })}
            />,
          )
        }
      />
      <SheetAction icon="share-outline" label={t('Share theme code')} onPress={() => showSheet(<ThemeShareSheet theme={theme} />)} />
      <SheetAction
        icon="trash-outline"
        label={t('Delete')}
        destructive
        onPress={() =>
          confirm({
            title: t('Delete “{name}”?', { name: theme.name }),
            message:
              themeStore.getState().preset === theme.id
                ? t('This is the theme you are using; the app goes back to the default look. You can import it again from its code.')
                : t('You can import it again later from its theme code.'),
            confirmLabel: t('Delete'),
            destructive: true,
            onConfirm: () => {
              deleteUserTheme(theme.id);
              showToast(t('Deleted “{name}”', { name: theme.name }));
            },
          })
        }
      />
    </View>
  );
}

function ThemeShareSheet({ theme }: { theme: UserTheme }) {
  const styles = useStyles();
  const colors = useColors();
  const code = encodeThemeCode(theme);
  const share = async () => {
    haptics.tap();
    try {
      if (canCopy) {
        await navigator.clipboard.writeText(code);
        haptics.success();
        showToast(t('Theme code copied'), 'success');
        closeSheet();
      } else {
        // No clipboard module on native; the system share sheet has "Copy" next to every app that can take it.
        await Share.share({ message: code, title: theme.name });
      }
    } catch {
      showToast(t('Could not share the code'), 'error');
    }
  };
  return (
    <View style={styles.root}>
      <SheetHeader title={theme.name} subtitle={t('Share this theme as a code')} />
      <View style={styles.body}>
        <ThemePreview palette={paletteOfDraft(theme)} />
        <Text variant="mono" selectable style={[styles.code, { color: colors.text }]}>
          {code}
        </Text>
        <Text variant="caption" color={colors.textSecondary}>
          {t('Anyone can paste this under Appearance, My themes, Import.')}
        </Text>
        <PrimaryButton label={canCopy ? t('Copy code') : t('Share code')} icon={canCopy ? 'copy-outline' : 'share-outline'} onPress={() => void share()} />
      </View>
    </View>
  );
}

/** Paste a theme code, check it, and add it to My themes. */
export function openThemeImport() {
  showSheet(<ThemeImportSheet />);
}

function ThemeImportSheet() {
  const styles = useStyles();
  const colors = useColors();
  const [text, setText] = useState('');
  const result = text.trim() ? decodeThemeCode(text) : null;
  const theme = result?.ok ? result.theme : null;

  const paste = async () => {
    try {
      setText(await navigator.clipboard.readText());
    } catch {
      showToast(t('Could not read the clipboard. Paste into the field instead.'), 'error');
    }
  };

  const doImport = () => {
    if (!theme) return;
    const existing = (themeStore.getState().custom ?? []).find(
      (t) => t.name === theme.name && t.bg === theme.bg && t.accent === theme.accent && t.backdrop === theme.backdrop,
    );
    if (existing) {
      // Importing the same code twice just switches to the theme that is already there.
      setThemePref({ preset: existing.id, accent: null, background: null, backdrop: null });
      closeSheet();
      showToast(t('“{name}” is already in My themes', { name: existing.name }));
      return;
    }
    const saved = addUserTheme(theme);
    if (!saved) {
      showToast(t('You can keep up to {n} themes. Delete one first.', { n: MAX_USER_THEMES }), 'error');
      return;
    }
    haptics.success();
    closeSheet();
    showToast(t('Imported “{name}”', { name: saved.name }), 'success');
  };

  return (
    <View style={styles.root}>
      <SheetHeader title={t('Import a theme')} subtitle={t('Paste a theme code')} />
      <View style={styles.body}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="blednify-theme:v1:…"
          placeholderTextColor={colors.textTertiary}
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          multiline
          maxLength={500}
          selectionColor={colors.accent}
          cursorColor={colors.accent}
          style={[styles.input, result && !result.ok && { borderColor: colors.danger }]}
          aria-invalid={result ? !result.ok : false}
        />
        {result && !result.ok ? (
          <Text variant="caption" color={colors.danger} accessibilityLiveRegion="polite">
            {result.error}
          </Text>
        ) : theme ? (
          <View style={styles.found}>
            <Text variant="bodyStrong" numberOfLines={1}>
              {theme.name}
            </Text>
            <ThemePreview palette={paletteOfDraft(theme)} />
          </View>
        ) : null}
        <View style={styles.buttons}>
          {canCopy ? <PrimaryButton label={t('Paste')} icon="copy-outline" variant="surface" onPress={() => void paste()} style={styles.flex} /> : null}
          <PrimaryButton label={t('Import')} icon="checkmark" disabled={!theme} onPress={doImport} style={styles.flex} />
        </View>
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { paddingBottom: space.md },
  body: { paddingHorizontal: space.xl, paddingTop: space.sm, gap: space.md },
  flex: { flex: 1 },
  code: { backgroundColor: colors.surface2, borderRadius: radius.md, padding: space.md },
  input: {
    minHeight: 84,
    maxHeight: 140,
    borderWidth: 1,
    borderColor: 'transparent',
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    padding: space.md,
    color: colors.text,
    fontSize: 14,
    textAlignVertical: 'top',
  },
  found: { gap: space.sm },
  buttons: { flexDirection: 'row', gap: space.md },
}));
