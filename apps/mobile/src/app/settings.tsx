import Constants from 'expo-constants';
import { Image } from 'expo-image';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { Linking, Platform, Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  appIconById,
  appIconSupported,
  checkAdmin,
  useAdminInfo,
  formatBytes,
  isCleartextPublic,
  normalizeServerUrl,
  rescanServer,
  saveConnection,
  serverUrlProblem,
  testServer,
  type ServerKind,
  type ServerTest,
  useDownloads,
  useLikedTracks,
  useServerStatus,
  useAppIcon,
  useSettings,
  clearListeningStats,
  connectListenBrainz,
  disconnectListenBrainz,
  LB_TOKEN_URL,
  setListenBrainzEnabled,
  setStatsEnabled,
  useListenBrainz,
  useStatsState,
  useThemePref,
  useUploads,
  fileStorageSupported,
} from '@/core';
import { attempt, errorMessage, importMusic } from '@/ui/actions';
import { Backdrop } from '@/ui/components/Backdrop';
import { BrandMark } from '@/ui/components/BrandMark';
import { confirm } from '@/ui/components/ConfirmSheet';
import { Icon, type IconName } from '@/ui/components/Icon';
import { LibraryBackupRows } from '@/ui/components/LibraryBackup';
import { ListRow } from '@/ui/components/ListRow';
import { PrimaryButton } from '@/ui/components/PrimaryButton';
import { ScreenHeader } from '@/ui/components/ScreenHeader';
import { Text } from '@/ui/components/Text';
import { plural } from '@/ui/format';
import { heldConfirm } from '@/ui/held';
import { haptics } from '@/ui/haptics';
import { nav } from '@/ui/nav';
import { showToast } from '@/ui/overlay';
import { useReadableColumn } from '@/ui/layout';
import { makeStyles, presetById, radius, space, useColors } from '@/ui/theme';
import { useGlassSurface } from '@/ui/chrome';

type TestResult = { ok: boolean; message: string } | null;

export default function SettingsScreen() {
  const styles = useStyles();
  const glass = useGlassSurface();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const readable = useReadableColumn();
  const settings = useSettings();
  const status = useServerStatus();
  const { bytesUsed, completedCount } = useDownloads();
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

  const version = Constants.expoConfig?.version ?? '—';
  const theme = useThemePref();
  const appIcon = useAppIcon();
  const themeLabel = presetById(theme.preset).name + (theme.accent || theme.background ? ' · custom colors' : '');

  return (
    <View style={styles.root}>
      <Backdrop />
      <ScreenHeader title="Settings" />
      <ScrollView contentContainerStyle={[styles.content, readable, { paddingBottom: insets.bottom + space.xxl }]} keyboardShouldPersistTaps="handled">
        <Section title="Server" icon="server-outline">
          <Text variant="caption">
            Address of your Blednify server, or of a Navidrome or other Subsonic server. Leave empty to use only music on
            this phone.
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
            <>
              <Text variant="caption">
                Your login on this Subsonic server (Navidrome, Gonic, Airsonic…). The password isn’t stored: the phone keeps
                the token the Subsonic API asks for.
              </Text>
              <TextInput
                value={user}
                onChangeText={(v) => {
                  setUser(v);
                  setResult(null);
                }}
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
                onChangeText={(v) => {
                  setPassword(v);
                  setResult(null);
                }}
                placeholder={subsonicSaved ? 'Password (saved, type to change)' : 'Password'}
                accessibilityLabel="Password"
                placeholderTextColor={colors.textTertiary}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="current-password"
                secureTextEntry
                returnKeyType="done"
                selectionColor={colors.accent}
                cursorColor={colors.accent}
                onSubmitEditing={() => void runTest()}
                style={styles.input}
              />
            </>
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
                This address uses http:// over the internet: your tokens travel unencrypted. Use https:// if the server
                supports it.
              </Text>
            </View>
          ) : null}
          {result ? (
            <View style={styles.result}>
              <Icon name={result.ok ? 'checkmark-circle' : 'alert-circle'} size={16} color={result.ok ? colors.success : colors.danger} />
              <Text variant="caption" color={result.ok ? colors.success : colors.danger} style={styles.flex}>
                {result.message}
              </Text>
            </View>
          ) : !dirty && settings.serverUrl ? (
            <View style={styles.result}>
              <View
                style={[styles.dot, { backgroundColor: status.online ? colors.success : status.isLoading ? colors.textTertiary : colors.danger }]}
              />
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

        <Section title="Playback" icon="play-forward-outline">
          <ToggleRow
            title="Autoplay similar songs"
            caption="When what you play runs out, keep going with more by the same artist, then the same album, then the rest of your library."
            value={settings.autoplay}
            onChange={settings.setAutoplay}
          />
          {settings.serverKind === 'subsonic' ? (
            <ToggleRow
              title="Report plays to the server"
              caption="Shows what's playing on the server and counts your plays there (and on Last.fm or ListenBrainz, if the server sends them on). Likes sync either way."
              value={settings.reportPlays}
              onChange={settings.setReportPlays}
            />
          ) : null}
        </Section>

        {fileStorageSupported ? (
          <Section title="Downloads" icon="arrow-down-circle-outline">
            <ToggleRow
              title="Download on Wi-Fi only"
              caption="Pause downloads on mobile data."
              value={settings.downloadOnWifiOnly}
              onChange={settings.setDownloadOnWifiOnly}
            />
            <LikedDownloadsRow value={settings.downloadLiked} onChange={settings.setDownloadLiked} />
          </Section>
        ) : null}

        <StatsSection />

        <ListenBrainzSection />

        <Section title="Lyrics" icon="text-outline">
          <ToggleRow
            title="Find lyrics online"
            caption="Sends the title and artist of songs imported to this phone to LRCLIB (lrclib.net) to find their lyrics. Server songs use the server’s lookup."
            value={settings.lyricsOnline}
            onChange={settings.setLyricsOnline}
          />
        </Section>

        {settings.serverKind === 'blednify' ? (
          <>
            <AdminSection />
            <View style={[styles.card, glass]}>
              <LibraryBackupRows icon={(name) => <RowIcon name={name} />} />
            </View>
          </>
        ) : null}

        <View style={[styles.card, glass]}>
          <ListRow
            leading={<RowIcon name="color-palette-outline" />}
            title="Appearance"
            subtitle={themeLabel}
            chevron
            onPress={nav.appearance}
          />
          {appIconSupported ? (
            <ListRow
              leading={<Image source={appIconById(appIcon).image} style={styles.rowAppIcon} />}
              title="App icon"
              subtitle={appIconById(appIcon).name}
              chevron
              onPress={nav.appIcon}
            />
          ) : null}
          {fileStorageSupported ? (
            <>
              <ListRow
                leading={<RowIcon name="folder-outline" />}
                title="Storage used"
                subtitle={`${formatBytes(bytesUsed)} · ${plural(completedCount, 'download')}`}
                chevron
                onPress={nav.downloads}
              />
              <ListRow
                leading={<RowIcon name="add-circle-outline" />}
                title="Import music"
                subtitle="Add audio files from this phone"
                chevron
                onPress={importMusic}
              />
            </>
          ) : null}
          <ListRow
            leading={<RowIcon name="heart-outline" />}
            title="Support Blednify"
            subtitle="Free, no ads. Donations keep it going"
            chevron
            onPress={() => void Linking.openURL(SUPPORT_URL)}
          />
        </View>

        <View style={[styles.card, glass]}>
          <ListRow
            leading={<RowIcon name="open-outline" />}
            title="Source code"
            subtitle="github.com/vetos5/blednify"
            chevron
            onPress={() => void Linking.openURL(SOURCE_URL)}
          />
          <ListRow
            leading={<RowIcon name="information-circle-outline" />}
            title="Licence: AGPL-3.0"
            subtitle="Free software. Read the full licence"
            chevron
            onPress={() => void Linking.openURL(`${SOURCE_URL}/blob/main/LICENSE`)}
          />
          <ListRow
            leading={<RowIcon name="musical-notes-outline" />}
            title="Demo music credits"
            subtitle="Who made the songs on the demo server"
            chevron
            onPress={() => void Linking.openURL(`${SOURCE_URL}/blob/main/docs/demo/CREDITS.md`)}
          />
        </View>

        <View style={styles.about}>
          <BrandMark size={64} />
          <Text variant="subheading">Blednify</Text>
          <Text variant="caption">Version {version}</Text>
          <Text variant="caption" style={styles.centerText}>
            No ads. No tracking. No accounts.{'\n'}Your music stays on your server and your phone.
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

/** "Download liked songs", with what it would still fetch. */
function LikedDownloadsRow({ value, onChange }: { value: boolean; onChange(v: boolean): void }) {
  const liked = useLikedTracks();
  const missing = liked.filter((t) => t.origin === 'remote' && !t.localUri);
  const bytes = missing.reduce((sum, t) => sum + (t.sizeBytes || 0), 0);
  const left = missing.length
    ? ` ${value ? 'Still to download' : 'That’s'} ${plural(missing.length, 'song')}${bytes ? `, about ${formatBytes(bytes)}` : ''}.`
    : liked.length && value
      ? ' All of them are on this phone.'
      : '';
  return (
    <ToggleRow
      title="Download liked songs"
      caption={`Keeps every song you like on this phone, so it plays without a connection.${left}`}
      value={value}
      onChange={onChange}
    />
  );
}

const SUPPORT_URL = 'https://vetos5.github.io/blednify/#support';
const SOURCE_URL = 'https://github.com/vetos5/blednify';

function StatsSection() {
  const stats = useStatsState();
  return (
    <Section title="Listening stats" icon="trending-up">
      <ToggleRow
        title="Keep listening stats"
        caption="Counts what you play, per day, for your stats and Encore. Only daily totals are kept, never when each song played. The backup on your server is encrypted with your library key, so the server can’t read it."
        value={stats.enabled}
        onChange={setStatsEnabled}
      />
      <ListRow leading={<RowIcon name="trending-up" />} title="Your stats" subtitle="Top songs, artists and your Encore" chevron onPress={nav.stats} />
      <ListRow
        leading={<RowIcon name="trash-outline" />}
        title="Clear listening history"
        subtitle={stats.status === 'error' && stats.error ? stats.error : 'On this device, in the backup and on your other devices'}
        onPress={() =>
          confirm({
            title: 'Clear listening history?',
            message: 'Your stats start from zero here, in the encrypted backup, and on your other devices when they next sync. Songs, likes and playlists stay.',
            confirmLabel: 'Clear',
            destructive: true,
            onConfirm: () =>
              void clearListeningStats().then(
                () => showToast('Listening history cleared', 'success'),
                (e) => showToast(errorMessage(e), 'error'),
              ),
          })
        }
      />
    </Section>
  );
}

function ListenBrainzSection() {
  const styles = useStyles();
  const colors = useColors();
  const lb = useListenBrainz();
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const connect = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const user = await connectListenBrainz(token);
      setToken('');
      haptics.success();
      showToast(`Connected to ListenBrainz as ${user}`, 'success');
    } catch (e) {
      setError(errorMessage(e));
      haptics.warn();
    } finally {
      setBusy(false);
    }
  };

  const disconnect = () =>
    confirm({
      title: 'Disconnect ListenBrainz?',
      message:
        'The token is removed from this device' +
        (lb.pending ? ` and the unsent ${plural(lb.pending, 'listen')} ${lb.pending === 1 ? 'is' : 'are'} dropped.` : '.') +
        ' Listens already on ListenBrainz stay there.',
      confirmLabel: 'Disconnect',
      destructive: true,
      onConfirm: () => {
        disconnectListenBrainz();
        showToast('ListenBrainz disconnected', 'success');
      },
    });

  if (!lb.user) {
    return (
      <Section title="ListenBrainz" icon="cloud-upload-outline">
        <Text variant="caption">
          Off unless you connect it. Sends the artist, title, album and length of each song you play, and when you played
          it, to your ListenBrainz account (listenbrainz.org). Nothing else, and nothing to your server.
        </Text>
        <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(LB_TOKEN_URL)} hitSlop={8}>
          <Text variant="caption" color={colors.accentText}>
            Copy your user token from listenbrainz.org/settings
          </Text>
        </Pressable>
        <TextInput
          value={token}
          onChangeText={(v) => {
            setToken(v);
            setError(null);
          }}
          placeholder="ListenBrainz user token"
          accessibilityLabel="ListenBrainz user token"
          placeholderTextColor={colors.textTertiary}
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
          returnKeyType="done"
          selectionColor={colors.accent}
          cursorColor={colors.accent}
          onSubmitEditing={() => void connect()}
          style={styles.input}
        />
        {error ? (
          <View style={styles.result}>
            <Icon name="alert-circle" size={16} color={colors.danger} />
            <Text variant="caption" color={colors.danger} style={styles.flex}>
              {error}
            </Text>
          </View>
        ) : null}
        <PrimaryButton label="Connect" icon="link-outline" onPress={() => void connect()} loading={busy} disabled={!token.trim()} />
      </Section>
    );
  }

  return (
    <Section title="ListenBrainz" icon="cloud-upload-outline">
      <ToggleRow
        title="Send listens to ListenBrainz"
        caption={`As ${lb.user}. Sends the artist, title, album and length of each song you play, and when, nothing else.`}
        value={lb.enabled}
        onChange={setListenBrainzEnabled}
      />
      {lb.rejected ? (
        <View style={styles.result}>
          <Icon name="alert-circle" size={16} color={colors.danger} />
          <Text variant="caption" color={colors.danger} style={styles.flex}>
            ListenBrainz refused the token. Disconnect and paste a new one; listens wait here until then.
          </Text>
        </View>
      ) : lb.enabled && lb.pending ? (
        <View style={styles.result}>
          <Icon name="time-outline" size={16} color={colors.textSecondary} />
          <Text variant="caption" style={styles.flex}>
            {plural(lb.pending, 'listen')} waiting to be sent
          </Text>
        </View>
      ) : null}
      <View style={styles.adminLinks}>
        <ListRow leading={<RowIcon name="close-circle-outline" />} title="Disconnect" subtitle="Remove the token from this device" onPress={disconnect} />
      </View>
    </Section>
  );
}

function ToggleRow({ title, caption, value, onChange }: { title: string; caption: string; value: boolean; onChange(v: boolean): void }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={styles.toggleRow}>
      <View style={styles.flex}>
        <Text variant="bodyStrong">{title}</Text>
        <Text variant="caption">{caption}</Text>
      </View>
      <Switch
        accessibilityLabel={title}
        value={value}
        onValueChange={(v) => {
          haptics.select();
          onChange(v);
        }}
        trackColor={{ false: colors.surface3, true: colors.accent }}
        thumbColor={colors.white}
        // react-native-web ignores thumbColor while on and falls back to a teal Material thumb.
        {...(Platform.OS === 'web' ? ({ activeThumbColor: colors.white } as object) : null)}
        ios_backgroundColor={colors.surface3}
      />
    </View>
  );
}

/** How often opening Settings asks the server again what its last scan held back. */
const ADMIN_RECHECK_MS = 30_000;
/** When the last check answered, and for which server and admin token (another pair is asked at once). */
let lastAdminCheck = { at: 0, for: '' };
let adminCheckInFlight = false;
/** The server|token pair Settings last asked about ('' when admin checks are off). */
let wantedAdminPair = '';

/**
 * Asks the server about held songs for `wantedAdminPair` unless that pair got an answer in the last
 * ADMIN_RECHECK_MS. A pair change while a check runs is asked about as soon as that check ends.
 */
function ensureAdminCheck() {
  const pair = wantedAdminPair;
  if (!pair || adminCheckInFlight) return;
  if (lastAdminCheck.for === pair && Date.now() - lastAdminCheck.at < ADMIN_RECHECK_MS) return;
  adminCheckInFlight = true;
  // Only an answer counts towards the throttle: after a failed check the next visit asks again.
  void checkAdmin()
    .then((r) => {
      lastAdminCheck = r.ok ? { at: Date.now(), for: pair } : { at: 0, for: '' };
    })
    .finally(() => {
      adminCheckInFlight = false;
      if (wantedAdminPair !== pair) ensureAdminCheck();
    });
}

/** Admin mode: upload / delete / rescan on the server with its ADMIN_TOKEN. */
function AdminSection() {
  const styles = useStyles();
  const colors = useColors();
  const settings = useSettings();
  const { active } = useUploads();
  const [token, setToken] = useState(settings.adminToken);
  const [checking, setChecking] = useState(false);
  const [rescanning, setRescanning] = useState(false);
  const [result, setResult] = useState<TestResult>(null);
  const dirty = token.trim() !== settings.adminToken;
  const info = useAdminInfo();
  const held = info?.held ?? 0;
  const canCheck = settings.adminMode && !!settings.adminToken && !!settings.serverUrl;

  // Learn what the server's last scan held back (an unmounted drive), so the admin sees it without rescanning.
  // Again on each visit (throttled): the server rescans on its own, holding or releasing songs.
  useFocusEffect(
    useCallback(() => {
      const pair = canCheck ? `${settings.serverUrl}|${settings.adminToken}` : '';
      // Any other pair since the last answer voids it: A → wrong token → A asks again, the count may have moved.
      if (lastAdminCheck.for !== pair) lastAdminCheck = { at: 0, for: '' };
      wantedAdminPair = pair;
      ensureAdminCheck();
    }, [canCheck, settings.serverUrl, settings.adminToken]),
  );

  const check = async () => {
    setChecking(true);
    setResult(null);
    const r = await checkAdmin(settings.serverUrl, token);
    setChecking(false);
    setResult(
      r.ok
        ? { ok: true, message: `Admin access OK · uploads up to ${formatBytes(r.maxUploadBytes ?? 0)}` }
        : { ok: false, message: r.error ?? 'Admin check failed' },
    );
    if (r.ok) {
      haptics.success();
      if (dirty) settings.setAdminToken(token);
    } else haptics.warn();
  };

  const rescan = async (confirmRemove?: number) => {
    setRescanning(true);
    const r = await attempt(rescanServer(confirmRemove));
    setRescanning(false);
    if (!r) return;
    if (r.held) {
      const n = r.held;
      // Many songs missing at once is what an unplugged drive looks like: the server waits for this confirmation.
      // Songs with a copy elsewhere move onto it when confirmed; only the rest leave likes and playlists.
      confirm({ ...heldConfirm({ held: n, heldFolders: r.heldFolders, heldWithCopy: r.heldWithCopy }), onConfirm: () => void rescan(n) });
      return;
    }
    showToast(`Rescanned · +${r.added} −${r.removed} · ${plural(r.total, 'song')}`, 'success');
  };

  return (
    <Section title="Admin" icon="shield-checkmark-outline">
      <ToggleRow
        title="Admin mode"
        caption="Upload music to your server and manage its library."
        value={settings.adminMode}
        onChange={settings.setAdminMode}
      />
      {settings.adminMode ? (
        <>
          <Text variant="caption">
            The server’s ADMIN_TOKEN. Stored on this phone and sent only with uploads, deletes and rescans.
          </Text>
          <TextInput
            value={token}
            onChangeText={(v) => {
              setToken(v);
              setResult(null);
            }}
            placeholder="Admin token"
            accessibilityLabel="Admin token"
            placeholderTextColor={colors.textTertiary}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
            returnKeyType="done"
            selectionColor={colors.accent}
            cursorColor={colors.accent}
            onSubmitEditing={check}
            style={styles.input}
          />
          {result ? (
            <View style={styles.result}>
              <Icon name={result.ok ? 'checkmark-circle' : 'alert-circle'} size={16} color={result.ok ? colors.success : colors.danger} />
              <Text variant="caption" color={result.ok ? colors.success : colors.danger} style={styles.flex}>
                {result.message}
              </Text>
            </View>
          ) : null}
          <View style={styles.buttons}>
            <PrimaryButton
              label="Check"
              icon="key-outline"
              variant="surface"
              onPress={check}
              loading={checking}
              disabled={!token.trim() || !settings.serverUrl}
              style={styles.flex}
            />
            <PrimaryButton
              label="Save"
              icon="checkmark"
              onPress={() => {
                settings.setAdminToken(token);
                showToast('Admin token saved', 'success');
              }}
              disabled={!dirty}
              style={styles.flex}
            />
          </View>
          <View style={styles.adminLinks}>
            {fileStorageSupported ? (
              <ListRow
                leading={<RowIcon name="cloud-upload-outline" />}
                title="Upload music"
                subtitle={active ? `${plural(active, 'file')} in progress` : 'Send audio files from this phone to the server'}
                chevron
                onPress={nav.upload}
              />
            ) : null}
            <ListRow
              leading={<RowIcon name="playlist-import" />}
              title="Import playlist"
              subtitle="Copy a Spotify, SoundCloud or YouTube playlist to the server"
              chevron
              onPress={nav.importPlaylist}
            />
            <ListRow
              leading={<RowIcon name="person-outline" />}
              title="Duplicate artists"
              subtitle="Merge artists written differently, like Пошлая Молли and Poshlaya Molly"
              chevron
              onPress={nav.duplicates}
            />
            {/* Songs held back by the last scan (an unmounted drive?): rescanning shows them again, or asks to remove them. */}
            <ListRow
              leading={<RowIcon name={held > 0 ? 'alert-circle-outline' : 'refresh'} color={held > 0 ? colors.warning : undefined} />}
              title={rescanning ? 'Rescanning…' : held > 0 ? 'Review missing songs' : 'Rescan server library'}
              subtitle={held > 0 ? `${plural(held, 'song')} missing · rescan to review` : 'Pick up files added to the music folder directly'}
              subtitleColor={held > 0 ? colors.warning : undefined}
              onPress={rescanning ? undefined : () => void rescan()}
            />
          </View>
        </>
      ) : null}
    </Section>
  );
}

function Section({ title, icon, children }: { title: string; icon: IconName; children: ReactNode }) {
  const styles = useStyles();
  const glass = useGlassSurface();
  const colors = useColors();
  return (
    <View style={[styles.card, glass]}>
      <View style={styles.sectionHead}>
        <Icon name={icon} size={18} color={colors.accentText} />
        <Text variant="micro">{title.toUpperCase()}</Text>
      </View>
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

function RowIcon({ name, color }: { name: IconName; color?: string }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={styles.rowIcon}>
      <Icon name={name} size={20} color={color ?? colors.text} />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  content: { paddingHorizontal: space.lg, paddingTop: space.sm, gap: space.lg },
  card: {
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.lg },
  sectionBody: { padding: space.lg, gap: space.md },
  input: {
    // Grows with the system font size (a fixed 48 clipped the masked token at the largest sizes).
    minHeight: 48,
    paddingVertical: space.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    paddingHorizontal: space.lg,
    color: colors.text,
    fontSize: Platform.OS === 'web' ? 16 : 15,
    fontWeight: '500',
  },
  result: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  dot: { width: 8, height: 8, borderRadius: 4 },
  buttons: { flexDirection: 'row', gap: space.md },
  adminLinks: { marginHorizontal: -space.lg, marginBottom: -space.lg },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  rowAppIcon: { width: 40, height: 40, borderRadius: 12 },
  rowIcon: { width: 40, height: 40, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface2 },
  about: { alignItems: 'center', gap: space.xs, paddingVertical: space.xl },
  centerText: { textAlign: 'center', marginTop: space.sm },
}));
