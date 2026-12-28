import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Platform, TextInput, View } from 'react-native';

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
import { useActiveHome, verifyHomeRoute, type VerifiedHome } from '@/core/server-route';
import { homeBase, needsConfirmation } from '@/core/server-route-pure';
import { errorMessage } from '@/ui/actions';
import { confirm } from '@/ui/components/ConfirmSheet';
import { Icon } from '@/ui/components/Icon';
import { PrimaryButton } from '@/ui/components/PrimaryButton';
import { Segmented } from '@/ui/components/Segmented';
import { Text } from '@/ui/components/Text';
import { plural } from '@/ui/format';
import { haptics } from '@/ui/haptics';
import { showToast } from '@/ui/overlay';
import { useColors } from '@/ui/theme';
import { DEVICE, isTv } from '@/ui/tv/tv';
import { TvPairPanel } from '@/ui/tv/TvPairPanel';
import { ResultLine, Section, type TestResult } from './parts';
import { setting } from './registry-pure';
import { SearchTarget } from './SearchTarget';
import { fieldsOnKindChange, loginIncomplete, planSave } from './save-plan';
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

/** The form of an address at home as it would be saved (what's typed, while it can't be). */
const homeText = (v: string) => homeBase(v) ?? normalizeServerUrl(v);

const HOME_EXAMPLE: Record<ServerKind, string> = {
  blednify: 'http://nas.local:8787',
  subsonic: 'http://nas.local:4533',
  jellyfin: 'http://nas.local:8096',
};

const kindParam = (v: string | undefined): ServerKind | null => (v === 'subsonic' || v === 'jellyfin' ? v : null);

/**
 * Where the songs come from: the server address, its login (a Blednify token, or a Navidrome/Jellyfin user and password), Test and Save.
 * "Use Navidrome" / "Use Jellyfin" can land on a Server page that is already open: the form starts over on the type in the param.
 */
export function ServerSection() {
  const params = useLocalSearchParams<{ kind?: string }>();
  // A phone saved a server over the TV's open form: it starts over, or Save would put the old address back.
  const [paired, setPaired] = useState(0);
  const form = <ServerForm key={`${params.kind ?? ''}:${paired}`} paramKind={paired ? null : kindParam(params.kind)} />;
  if (!isTv) return form;
  return (
    <>
      <TvPairPanel onPaired={() => setPaired((n) => n + 1)} />
      {form}
    </>
  );
}

function ServerForm({ paramKind }: { paramKind: ServerKind | null }) {
  const styles = useSettingsStyles();
  const colors = useColors();
  const settings = useSettings();
  const activeHome = useActiveHome();
  const homeSupported = Platform.OS !== 'web';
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
  const [home, setHome, homeRef] = useField(firstKind === settings.serverKind ? settings.homeRoute?.home ?? '' : '');
  const [saving, setSaving] = useState(false);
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
    setHome(to === settings.serverKind ? settings.homeRoute?.home ?? '' : '');
    setResult(null);
  };

  const normalized = normalizeServerUrl(url);
  // The login saved for the server type the form is on (a Navidrome login is no Jellyfin login).
  const loginSaved = settings.serverKind === kind ? (kind === 'subsonic' ? settings.subsonic : kind === 'jellyfin' ? settings.jellyfin : null) : null;
  const dirty =
    normalized !== settings.serverUrl ||
    (homeSupported && homeText(home) !== (settings.homeRoute?.home ?? '')) ||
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

  /** `confirmed`: the person accepted an http:// address at home that can't prove who it is. */
  const save = async (confirmed = false) => {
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
    const homeTarget = homeSupported && homeRef.current.trim() ? homeText(homeRef.current) : '';
    if (homeTarget && !target) {
      setResult({ ok: false, message: 'Enter the main server address first.' });
      return;
    }
    const existing = settings.homeRoute;
    /** The saved address at home, unchanged: nothing to check again. */
    const unchanged = (savedKind: ServerKind) =>
      !!existing && target === settings.serverUrl && homeTarget === existing.home && existing.kind === savedKind;
    if (!confirmed && homeTarget && needsConfirmation(kind, homeTarget) && !unchanged(kind)) {
      confirm({
        title: 'Use this http:// address at home?',
        message:
          'Over http:// the server can’t prove who it is. On another network, a device that has the same address could receive your login. The app uses it only on Wi-Fi or wired, never on mobile data.',
        confirmLabel: 'Use it',
        onConfirm: () => void save(true),
      });
      return;
    }
    const checkHome = async (savedKind: ServerKind, accessToken = ''): Promise<VerifiedHome | null | undefined> => {
      if (!homeTarget) return null;
      return unchanged(savedKind) ? undefined : verifyHomeRoute(target, homeTarget, savedKind, accessToken);
    };
    /** What the form shows after a save. */
    const showHome = (route: VerifiedHome | null | undefined) => setHome(route === undefined ? homeTarget : (route?.route.home ?? ''));
    setSaving(true);
    try {
      if (plan.type === 'blednify') {
        const route = await checkHome('blednify', plan.token.trim());
        saveConnection(plan.url, plan.token, null, null, route);
        showHome(route);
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
      const route = await checkHome(jellyfin ? 'jellyfin' : subsonic ? 'subsonic' : 'blednify');
      saveConnection(target, '', subsonic, jellyfin, route);
      showHome(route);
      setUrl(target);
      setPassword('');
      showToast('Server saved', 'success');
    } catch (e) {
      setResult({ ok: false, message: errorMessage(e) });
      haptics.warn();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Section>
      <SearchTarget id="server-type">
        <Segmented
          label={setting('server-type').title}
          options={SERVER_KINDS}
          value={kind}
          onChange={(next) => { if (!saving && !testing) changeKind(next); }}
        />
      </SearchTarget>
      <View style={styles.fieldHead}>
        {homeSupported ? <Text variant="bodyStrong">{setting('server-address').title}</Text> : null}
        <Text variant="caption">
          {kind === 'blednify'
            ? `Address of your Blednify server. Leave empty to use only music on this ${DEVICE}.`
            : kind === 'jellyfin'
              ? `Address of your Jellyfin server. Only its music libraries are used. Leave empty to use only music on this ${DEVICE}.`
              : `Address of your Navidrome or other Subsonic server. Leave empty to use only music on this ${DEVICE}.`}
        </Text>
      </View>
      <SearchTarget id="server-address">
        <TextInput
          disableFullscreenUI
          editable={!saving}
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
      {homeSupported ? (
        <SearchTarget id="home-address">
          <View style={styles.addressFields}>
            <View style={styles.fieldHead}>
              <Text variant="bodyStrong">{setting('home-address').title}</Text>
              <Text variant="caption">{setting('home-address').caption}</Text>
            </View>
            <TextInput
              disableFullscreenUI
              value={home}
              editable={!saving}
              onChangeText={(v) => {
                setHome(v);
                setResult(null);
              }}
              placeholder={`Optional · ${HOME_EXAMPLE[kind]}`}
              accessibilityLabel={setting('home-address').title}
              placeholderTextColor={colors.textTertiary}
              autoCapitalize="none"
              autoCorrect={false}
              inputMode="url"
              keyboardType="url"
              returnKeyType="done"
              selectionColor={colors.accent}
              cursorColor={colors.accent}
              style={styles.input}
            />
            {settings.homeRoute && kind === settings.serverKind ? (
              <View style={styles.result} accessibilityLiveRegion="polite">
                <Icon name={activeHome ? 'home' : 'server-outline'} size={16} color={activeHome ? colors.success : colors.textSecondary} />
                <Text variant="caption" style={styles.flex}>
                  {activeHome ? `Using the home address · ${activeHome}` : `Using the main address · ${settings.serverUrl}`}
                </Text>
              </View>
            ) : null}
          </View>
        </SearchTarget>
      ) : null}
      {kind === 'blednify' ? (
        <>
          <Text variant="caption">
            {status.needsToken ? 'This server needs an access token: its LISTEN_TOKEN.' : 'Access token: your server’s LISTEN_TOKEN, if it has one.'} Stored on this {DEVICE}.
          </Text>
          <SearchTarget id="access-token">
            <TextInput
              disableFullscreenUI
              editable={!saving}
              value={token}
              onChangeText={(v) => {
                setToken(v);
                setResult(null);
              }}
              placeholder="Access token"
              accessibilityLabel={setting('access-token').title}
              placeholderTextColor={colors.textTertiary}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              returnKeyType="done"
              selectionColor={colors.accent}
              cursorColor={colors.accent}
              onSubmitEditing={() => { if (!saving) void runTest(); }}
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
                  ? 'Needs its access token'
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
          disabled={!normalized || saving}
          style={styles.flex}
        />
        <PrimaryButton label="Save" icon="checkmark" onPress={() => void save()} loading={saving} disabled={!dirty || testing || saving || needsLogin} style={styles.flex} />
      </View>
    </Section>
  );
}
