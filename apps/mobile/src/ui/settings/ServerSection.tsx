import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { TextInput, View } from 'react-native';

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
import { draftKindStore } from './draft-kind';
import { Icon } from '@/ui/components/Icon';
import { PrimaryButton } from '@/ui/components/PrimaryButton';
import { Segmented } from '@/ui/components/Segmented';
import { Text } from '@/ui/components/Text';
import { plural } from '@/ui/format';
import { haptics } from '@/ui/haptics';
import { showToast } from '@/ui/overlay';
import { useColors } from '@/ui/theme';
import { ResultLine, Section, type TestResult } from './parts';
import { loginIncomplete, planSave } from './save-plan';
import { useSettingsStyles } from './styles';
import { useField } from './useField';
import { LoginFields } from './LoginFields';

const SERVER_KINDS: readonly { value: ServerKind; label: string }[] = [
  { value: 'blednify', label: 'Blednify' },
  { value: 'subsonic', label: 'Navidrome / Subsonic' },
  { value: 'jellyfin', label: 'Jellyfin' },
];

/** What an address looks like per server type (each one's default port). */
const ADDRESS_EXAMPLE: Record<ServerKind, string> = {
  blednify: 'http://192.168.1.10:8787',
  subsonic: 'http://192.168.1.10:4533',
  jellyfin: 'http://192.168.1.10:8096',
};

const kindParam = (v: string | undefined): ServerKind | null => (v === 'subsonic' || v === 'jellyfin' ? v : null);

/** Where the songs come from: the server address, its login (a Blednify token, or a Navidrome/Jellyfin user and password), Test and Save. */
export function ServerSection() {
  const styles = useSettingsStyles();
  const colors = useColors();
  const settings = useSettings();
  const status = useServerStatus();
  // Fields keep their latest text in a ref too: Save pressed right after typing must not use the text from before.
  const [url, setUrl, urlRef] = useField(settings.serverUrl);
  const [token, setToken, tokenRef] = useField(settings.accessToken);
  const params = useLocalSearchParams<{ kind?: string }>();
  const [kind, setKind] = useState<ServerKind>(kindParam(params.kind) ?? settings.serverKind);
  // "Use Navidrome" / "Use Jellyfin" can land on a Settings screen that is already open: follow the param, not just its first value.
  useEffect(() => {
    draftKindStore.setState({ kind });
    return () => draftKindStore.setState({ kind: null });
  }, [kind]);
  const [seenKind, setSeenKind] = useState(params.kind);
  if (params.kind !== seenKind) {
    setSeenKind(params.kind);
    const next = kindParam(params.kind);
    if (next) setKind(next);
  }
  const [user, setUser, userRef] = useField(settings.subsonic?.user ?? settings.jellyfin?.user ?? '');
  const [password, setPassword, passwordRef] = useField('');
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<TestResult>(null);

  const normalized = normalizeServerUrl(url);
  // The login saved for the server type the form is on (a Navidrome login is no Jellyfin login).
  const loginSaved = settings.serverKind === kind ? (kind === 'subsonic' ? settings.subsonic : kind === 'jellyfin' ? settings.jellyfin : null) : null;
  const dirty =
    normalized !== settings.serverUrl ||
    kind !== settings.serverKind ||
    (kind === 'blednify' ? token.trim() !== settings.accessToken : user.trim() !== (loginSaved?.user ?? '') || !!password);

  // Nothing to save yet: a Navidrome/Jellyfin address without its login, or another server type with no address (an empty
  // address means "remove the server", which only makes sense on the type that is saved).
  const needsLogin = loginIncomplete({ url: normalized, kind, user, password, saved: loginSaved }) || (!normalized && kind !== settings.serverKind);

  const runTest = async (): Promise<ServerTest | null> => {
    const target = normalizeServerUrl(urlRef.current);
    if (!target) return null;
    setTesting(true);
    setResult(null);
    try {
      const r = await testServer(
        target,
        kind === 'blednify' ? tokenRef.current : '',
        kind !== 'blednify' ? { user: userRef.current, password: passwordRef.current, kind } : undefined,
      );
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
    // Read the fields now, not what this render saw (see useField).
    const target = normalizeServerUrl(urlRef.current);
    const plan = planSave({
      url: target,
      urlProblem: target ? serverUrlProblem(target) : null,
      kind,
      token: tokenRef.current,
      user: userRef.current,
      password: passwordRef.current,
      saved: loginSaved,
    });
    if (plan.type === 'error') {
      setResult({ ok: false, message: plan.message });
      haptics.warn();
      return;
    }
    if (plan.type === 'blednify') {
      saveConnection(plan.url, plan.token);
      setUrl(plan.url);
      setToken(plan.token.trim());
      showToast(plan.url ? 'Server saved' : 'Server removed — offline mode', 'success');
      return;
    }
    // Keep the saved login when only the address changed; a new password is checked before it is saved.
    let subsonic = kind === 'subsonic' ? settings.subsonic : null;
    let jellyfin = kind === 'jellyfin' ? settings.jellyfin : null;
    if (plan.type === 'login-test') {
      const r = await runTest();
      if (!r?.ok) return;
      // The test may have found the other kind of server than the form was on: save what it found.
      subsonic = r.subsonic ?? null;
      jellyfin = r.jellyfin ?? null;
      if (!subsonic && !jellyfin) return;
    }
    saveConnection(target, '', subsonic, jellyfin);
    setUrl(target);
    setPassword('');
    showToast('Server saved', 'success');
  };

  return (
    <Section title="Server" icon="server-outline">
      <Segmented
        label="Server type"
        options={SERVER_KINDS}
        value={kind}
        onChange={(k) => {
          // The address that is still there is the other server type's own (the saved one, or none yet): it isn't this
          // type's server, so show this type's saved address, or an empty field. An address typed by hand stays.
          const left = settings.serverKind === kind ? settings.serverUrl : '';
          if (normalizeServerUrl(urlRef.current) === left) setUrl(k === settings.serverKind ? settings.serverUrl : '');
          setKind(k);
          setResult(null);
        }}
      />
      <Text variant="caption">
        {kind === 'blednify'
          ? 'Address of your Blednify server. Leave empty to use only music on this phone.'
          : kind === 'jellyfin'
            ? 'Address of your Jellyfin server. Only its music libraries are used. Leave empty to use only music on this phone.'
            : 'Address of your Navidrome or other Subsonic server. Leave empty to use only music on this phone.'}
      </Text>
      <TextInput
        value={url}
        onChangeText={(v) => {
          setUrl(v);
          setResult(null);
        }}
        placeholder={ADDRESS_EXAMPLE[kind]}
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
        <LoginFields
          kind={kind}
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
          passwordSaved={!!loginSaved}
        />
      )}
      {normalized && isCleartextPublic(normalized) && (token.trim() || settings.adminToken || kind !== 'blednify') ? (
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
        <PrimaryButton label="Save" icon="checkmark" onPress={() => void save()} disabled={!dirty || testing || needsLogin} style={styles.flex} />
      </View>
    </Section>
  );
}
