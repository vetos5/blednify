import { TextInput } from 'react-native';

import { Text } from '@/ui/components/Text';
import { useColors } from '@/ui/theme';
import { useSettingsStyles } from './styles';

/** The login of a Subsonic server (Navidrome, Gonic…): username and password. */
export function SubsonicFields({
  user,
  onUserChange,
  password,
  onPasswordChange,
  onSubmit,
  passwordSaved,
}: {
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
        Your login on this Subsonic server (Navidrome, Gonic, Airsonic…). The password isn’t stored: the phone keeps the token
        the Subsonic API asks for.
      </Text>
      <TextInput
        value={user}
        onChangeText={onUserChange}
        placeholder="Username"
        accessibilityLabel="Username"
        placeholderTextColor={colors.textTertiary}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username"
        returnKeyType="next"
        selectionColor={colors.accent}
        cursorColor={colors.accent}
        style={styles.input}
      />
      <TextInput
        value={password}
        onChangeText={onPasswordChange}
        placeholder={passwordSaved ? 'Password (saved, type to change)' : 'Password'}
        accessibilityLabel="Password"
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
    </>
  );
}
