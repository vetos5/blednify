import { SearchTarget } from './SearchTarget';
import { setting } from './registry-pure';
import { TextInput } from 'react-native';

import { Text } from '@/ui/components/Text';
import { useColors } from '@/ui/theme';
import { useSettingsStyles } from './styles';
import { t } from '@/i18n';

/** The login of a Navidrome/Subsonic or Jellyfin server: username and password. */
export function LoginFields({
  kind,
  user,
  onUserChange,
  password,
  onPasswordChange,
  onSubmit,
  passwordSaved,
}: {
  kind: 'subsonic' | 'jellyfin';
  user: string;
  onUserChange(v: string): void;
  password: string;
  onPasswordChange(v: string): void;
  /** Return key on the password field: test the connection. */
  onSubmit(): void;
  /** A login is already saved for this server (the password isn't kept, only the token). */
  passwordSaved: boolean;
}) {
  const styles = useSettingsStyles();
  const colors = useColors();
  return (
    <>
      <Text variant="caption">
        {kind === 'jellyfin'
          ? t('Your login on this Jellyfin server. The password isn’t stored: the phone keeps the access token Jellyfin gives it, and only music libraries are used.')
          : t('Your login on this Subsonic server (Navidrome, Gonic, Airsonic…). The password isn’t stored: the phone keeps the token the Subsonic API asks for.')}
      </Text>
      <SearchTarget id="username">
        <TextInput
          value={user}
          onChangeText={onUserChange}
          placeholder={t('Username')}
          accessibilityLabel={setting('username').title}
          placeholderTextColor={colors.textTertiary}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username"
          returnKeyType="next"
          selectionColor={colors.accent}
          cursorColor={colors.accent}
          style={styles.input}
        />
      </SearchTarget>
      <SearchTarget id="password">
        <TextInput
          value={password}
          onChangeText={onPasswordChange}
          placeholder={passwordSaved ? t('Password (saved, type to change)') : t('Password')}
          accessibilityLabel={setting('password').title}
          placeholderTextColor={colors.textTertiary}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="current-password"
          secureTextEntry
          returnKeyType="done"
          selectionColor={colors.accent}
          cursorColor={colors.accent}
          onSubmitEditing={onSubmit}
          style={styles.input}
        />
      </SearchTarget>
    </>
  );
}
