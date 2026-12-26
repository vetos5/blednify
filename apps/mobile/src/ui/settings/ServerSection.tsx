import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { TextInput, View } from 'react-native';

import {
  isCleartextPublic,
  normalizeServerUrl,
  readLastLogins,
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
import { Segmented } from '@/ui/components/Segmented';
import { Text } from '@/ui/components/Text';
import { plural } from '@/ui/format';
import { haptics } from '@/ui/haptics';
import { showToast } from '@/ui/overlay';
import { useColors } from '@/ui/theme';
import { ResultLine, Section, type TestResult } from './parts';
import { fieldsOnKindChange, loginIncomplete, planSave } from './save-plan';
import { setting } from './registry-pure';
import { SearchTarget } from './SearchTarget';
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

/**
 * Where the songs come from: the server address, its login (a Blednify token, or a Navidrome/Jellyfin user and password), Test and Save.
 * "Use Navidrome" / "Use Jellyfin" can land on a Server page that is already open: the form starts over on the type in the param.
 */
export function ServerSection() {
  const params = useLocalSearchParams<{ kind?: string }>();
  return <ServerForm key={params.kind ?? ''} paramKind={kindParam(params.kind)} />;
}

function ServerForm({ paramKind }: { paramKind: ServerKind | null }) {
  const styles = useSettingsStyles();
  const colors = useColors();
  const settings = useSettings();
  const status = useServerStatus();
  // Only the saved server is kept: its address and username show on its own type's tab. A Navidrome / Jellyfin login that was
  // left for another server type brings its address and username back on its tab (never the password); other tabs start empty.
  // Read on each render (a few bytes of kv): the saved server changes under this form when Save switches its type.
  const last = readLastLogins();
  const savedServer = {
    kind: settings.serverKind,
    url: settings.serverUrl,
    user: (settings.serverKind === 'subsonic' ? settings.subsonic?.user : settings.serverKind === 'jellyfin' ? settings.jellyfin?.user : undefined) ?? '',
    last,
  };
  const firstKind = paramKind ?? settings.serverKind;
  const first = fieldsOnKindChange({ from: savedServer.kind, to: firstKind, url: savedServer.url, user: savedServer.user, saved: savedServer });
  // Fields keep their latest text in a ref too: Save pressed right after typing must not use the text from before.
  const [url, setUrl, urlRef] = useField(first.url);
  const [token, setToken, tokenRef] = useField(settings.accessToken);
  const [user, setUser, userRef] = useField(first.user);
  const [kind, setKind] = useState<ServerKind>(firstKind);
  const [password, setPassword, passwordRef] = useField('');
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<TestResult>(null);

  /** The server type changed: the address and username follow it (see `fieldsOnKindChange`); a typed address stays as typed. */
  const changeKind = (to: ServerKind) => {
    const typed = urlRef.current;
    const next = fieldsOnKindChange({ from: kind, to, url: normalizeServerUrl(typed), user: userRef.current, saved: savedServer });
    setUrl(next.url === normalizeServerUrl(typed) ? typed : next.url);
    setUser(next.user);
    setKind(to);
    setResult(null);
  };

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
    <Section>
      <SearchTarget id="server-type">
        <Segmented
          label={setting('server-type').title}
          options={SERVER_KINDS}
          value={kind}
          onChange={changeKind}
        />
      </SearchTarget>
      <Text variant="caption">
        {kind === 'blednify'
          ? 'Address of your Blednify server. Leave empty to use only music on this phone.'
          : kind === 'jellyfin'
            ? 'Address of your Jellyfin server. Only its music libraries are used. Leave empty to use only music on this phone.'
            : 'Address of your Navidrome or other Subsonic server. Leave empty to use only music on this phone.'}
      </Text>
      <SearchTarget id="server-address">
        <TextInput
          value={url}
          onChangeText={(v) => {
            setUrl(v);
            setResult(null);
          }}
          placeholder={ADDRESS_EXAMPLE[kind]}
          accessibilityLabel={setting('server-address').title}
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
      </SearchTarget>
      {kind === 'blednify' ? (
        <>
          <Text variant="caption">
            Access token, only if the server requires one (for example behind a Cloudflare tunnel). Stored on this phone.
          </Text>
          <SearchTarget id="access-token">
            <TextInput
              value={token}
              onChangeText={(v) => {
                setToken(v);
                setResult(null);
              }}
              placeholder="Access token (optional)"
              accessibilityLabel={setting('access-token').title}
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
          </SearchTarget>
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
