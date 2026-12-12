import { View } from 'react-native';

import { addUserTheme, deleteUserTheme, themeStore, updateUserTheme, type UserTheme } from '@/core';
import { MAX_THEME_NAME, MAX_USER_THEMES, nextThemeName, type ThemeDraft } from '@/core/theme-pref';

import { haptics } from '../haptics';
import { showSheet, showToast } from '../overlay';
import { SheetAction, SheetHeader } from './ActionSheet';
import { confirm } from './ConfirmSheet';
import { PromptSheet } from './PromptSheet';

const validName = (name: string) => (name.length > MAX_THEME_NAME ? `Keep the name to ${MAX_THEME_NAME} characters or fewer.` : null);

/** Asks for a name, then saves `draft` as a new theme and switches to it. */
export function promptSaveTheme(draft: Omit<ThemeDraft, 'name'>) {
  const taken = themeStore.getState().custom ?? [];
  if (taken.length >= MAX_USER_THEMES) {
    showToast(`You can keep up to ${MAX_USER_THEMES} themes. Delete one first.`, 'error');
    return;
  }
  showSheet(
    <PromptSheet
      title="Name your theme"
      initialValue={nextThemeName(taken)}
      validate={validName}
      submitLabel="Save theme"
      onSubmit={(name) => {
        const saved = addUserTheme({ ...draft, name });
        if (saved) {
          haptics.success();
          showToast(`Saved “${saved.name}”`, 'success');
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
      <SheetHeader title={theme.name} subtitle="Your theme" />
      <SheetAction
        icon="pencil-outline"
        label="Rename"
        onPress={() =>
          showSheet(
            <PromptSheet
              title="Rename theme"
              initialValue={theme.name}
              validate={validName}
              submitLabel="Rename"
              onSubmit={(name) => updateUserTheme(theme.id, { name })}
            />,
          )
        }
      />
      <SheetAction
        icon="trash-outline"
        label="Delete"
        destructive
        onPress={() =>
          confirm({
            title: `Delete “${theme.name}”?`,
            message:
              themeStore.getState().preset === theme.id
                ? 'This is the theme you are using; the app goes back to the default look. You can import it again from its code.'
                : 'You can import it again later from its theme code.',
            confirmLabel: 'Delete',
            destructive: true,
            onConfirm: () => {
              deleteUserTheme(theme.id);
              showToast(`Deleted “${theme.name}”`);
            },
          })
        }
      />
    </View>
  );
}
