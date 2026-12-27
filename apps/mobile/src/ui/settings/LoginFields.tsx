import { SearchTarget } from './SearchTarget';
import { setting } from './registry-pure';
import { TextInput } from 'react-native';

import { Text } from '@/ui/components/Text';
import { useColors } from '@/ui/theme';
import { DEVICE } from '@/ui/tv/tv';
import { useSettingsStyles } from './styles';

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
          ? `Your login on this Jellyfin server. The password isn’t stored: the ${DEVICE} keeps the access token Jellyfin gives it, and only music libraries are used.`
          : `Your login on this Subsonic server (Navidrome, Gonic, Airsonic…). The password isn’t stored: the ${DEVICE} keeps the token the Subsonic API asks for.`}
      </Text>
      <SearchTarget id="username">
        <TextInput
          disableFullscreenUI
          value={user}
          onChangeText={onUserChange}
          placeholder="Username"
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
          disableFullscreenUI
          value={password}
          onChangeText={onPasswordChange}
          placeholder={passwordSaved ? 'Password (saved, type to change)' : 'Password'}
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
