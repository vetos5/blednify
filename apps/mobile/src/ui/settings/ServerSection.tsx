import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';

import {
  isCleartextPublic,
  normalizeServerUrl,
  saveConnection,
  serverUrlProblem,
  testServer,
  useServerStatus,
  useSettings,
  type ServerKind,
  type ServerTest,
} from '@/core';
import { errorMessage } from '@/ui/actions';
import { Icon } from '@/ui/components/Icon';
import { PrimaryButton } from '@/ui/components/PrimaryButton';
import { Text } from '@/ui/components/Text';
import { plural } from '@/ui/format';
import { haptics } from '@/ui/haptics';
import { showToast } from '@/ui/overlay';
import { useColors } from '@/ui/theme';
import { ResultLine, Section, type TestResult } from './parts';
import { useSettingsStyles } from './styles';
import { SubsonicFields } from './SubsonicFields';

/** Where the songs come from: the server address, its login (a Blednify token, or a Subsonic user and password), Test and Save. */
export function ServerSection() {
  const styles = useSettingsStyles();
  const colors = useColors();
  const settings = useSettings();
  const status = useServerStatus();
  const [url, setUrl] = useState(settings.serverUrl);
  const [token, setToken] = useState(settings.accessToken);
  const params = useLocalSearchParams<{ kind?: string }>();
  const [kind, setKind] = useState<ServerKind>(params.kind === 'subsonic' ? 'subsonic' : settings.serverKind);
  // "Use Navidrome" can land on a Settings screen that is already open: follow the param, not just its first value.
  const [seenKind, setSeenKind] = useState(params.kind);
  if (params.kind !== seenKind) {
    setSeenKind(params.kind);
    if (params.kind === 'subsonic') setKind('subsonic');
  }
  const [user, setUser] = useState(settings.subsonic?.user ?? '');
  const [password, setPassword] = useState('');
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<TestResult>(null);

  const normalized = normalizeServerUrl(url);
  const subsonicSaved = settings.serverKind === 'subsonic' ? settings.subsonic : null;
  const dirty =
    normalized !== settings.serverUrl ||
    kind !== settings.serverKind ||
    (kind === 'blednify' ? token.trim() !== settings.accessToken : user.trim() !== (subsonicSaved?.user ?? '') || !!password);

  const runTest = async (): Promise<ServerTest | null> => {
    if (!normalized) return null;
    setTesting(true);
    setResult(null);
    try {
      const r = await testServer(normalized, kind === 'blednify' ? token : '', kind === 'subsonic' ? { user, password } : undefined);
      if (r.kind && r.kind !== kind) setKind(r.kind);
      const name = r.flavor ? r.flavor.charAt(0).toUpperCase() + r.flavor.slice(1) : r.kind === 'subsonic' ? 'Subsonic' : null;
      setResult(
        r.ok
          ? { ok: true, message: `Connected${name ? ` to ${name}` : ''}${r.trackCount !== undefined ? ` · ${plural(r.trackCount, 'song')}` : ''}` }
          : { ok: false, message: r.error ?? 'Could not reach server' },
      );
      if (r.ok) haptics.success();
      else haptics.warn();
      return r;
    } catch (e) {
      setResult({ ok: false, message: errorMessage(e) });
      haptics.warn();
      return null;
    } finally {
      setTesting(false);
    }
  };

  const save = async () => {
    const problem = normalized ? serverUrlProblem(normalized) : null;
    if (problem) {
      setResult({ ok: false, message: problem });
      haptics.warn();
      return;
    }
    if (normalized && kind === 'subsonic') {
      // Keep the saved login when only the address changed; a new password is checked before it is saved.
      let auth = !password && subsonicSaved && subsonicSaved.user === user.trim() ? subsonicSaved : null;
      if (!auth) {
        if (!user.trim() || !password) {
          setResult({ ok: false, message: 'Enter the username and password for this server' });
          haptics.warn();
          return;
        }
        const r = await runTest();
        if (!r?.ok || !r.subsonic) return;
        auth = r.subsonic;
      }
      saveConnection(normalized, '', auth);
      setUrl(normalized);
      setPassword('');
      showToast('Server saved', 'success');
      return;
    }
    saveConnection(normalized, token);
    setUrl(normalized);
    setToken(token.trim());
    showToast(normalized ? 'Server saved' : 'Server removed — offline mode', 'success');
  };

  return (
    <Section title="Server" icon="server-outline">
      <Text variant="caption">
        Address of your Blednify server, or of a Navidrome or other Subsonic server. Leave empty to use only music on this
        phone.
      </Text>
      <TextInput
        value={url}
        onChangeText={(v) => {
          setUrl(v);
          setResult(null);
        }}
        placeholder="http://192.168.1.10:8787"
        accessibilityLabel="Server address"
        placeholderTextColor={colors.textTertiary}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        inputMode="url"
        returnKeyType="done"
        selectionColor={colors.accent}
        cursorColor={colors.accent}
        onSubmitEditing={() => void runTest()}
        style={styles.input}
      />
      {kind === 'blednify' ? (
        <>
          <Text variant="caption">
            Access token, only if the server requires one (for example behind a Cloudflare tunnel). Stored on this phone.
          </Text>
          <TextInput
            value={token}
            onChangeText={(v) => {
              setToken(v);
              setResult(null);
            }}
            placeholder="Access token (optional)"
            accessibilityLabel="Access token"
            placeholderTextColor={colors.textTertiary}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
            returnKeyType="done"
            selectionColor={colors.accent}
            cursorColor={colors.accent}
            onSubmitEditing={runTest}
            style={styles.input}
          />
        </>
      ) : (
        <SubsonicFields
          user={user}
          onUserChange={(v) => {
            setUser(v);
            setResult(null);
          }}
          password={password}
          onPasswordChange={(v) => {
            setPassword(v);
            setResult(null);
          }}
          onSubmit={() => void runTest()}
          passwordSaved={!!subsonicSaved}
        />
      )}
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          setKind(kind === 'blednify' ? 'subsonic' : 'blednify');
          setResult(null);
        }}
        hitSlop={8}>
        <Text variant="caption" color={colors.accentText}>
          {kind === 'blednify' ? 'Using Navidrome or another Subsonic server?' : 'Using a Blednify server?'}
        </Text>
      </Pressable>
      {normalized && isCleartextPublic(normalized) && (token.trim() || settings.adminToken || kind === 'subsonic') ? (
        <View style={styles.result}>
          <Icon name="alert-circle-outline" size={16} color={colors.warning} />
          <Text variant="caption" color={colors.warning} style={styles.flex}>
            This address uses http:// over the internet: your tokens travel unencrypted. Use https:// if the server supports it.
          </Text>
        </View>
      ) : null}
      {result ? (
        <ResultLine result={result} />
      ) : !dirty && settings.serverUrl ? (
        <View style={styles.result}>
          <View style={[styles.dot, { backgroundColor: status.online ? colors.success : status.isLoading ? colors.textTertiary : colors.danger }]} />
          <Text variant="caption" style={styles.flex}>
            {status.isLoading
              ? 'Checking…'
              : status.online
                ? `Online · ${plural(status.trackCount, 'song')}`
                : status.needsToken
                  ? 'Server needs the access token below'
                  : 'Offline'}
          </Text>
        </View>
      ) : null}
      <View style={styles.buttons}>
        <PrimaryButton
          label="Test"
          icon="pulse"
          variant="surface"
          onPress={() => void runTest()}
          loading={testing}
          disabled={!normalized}
          style={styles.flex}
        />
        <PrimaryButton label="Save" icon="checkmark" onPress={() => void save()} disabled={!dirty || testing} style={styles.flex} />
      </View>
    </Section>
  );
}
