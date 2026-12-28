import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { TextInput, View } from 'react-native';

import { checkAdmin, fileStorageSupported, formatBytes, rescanServer, useAdminInfo, useSettings, useUploads } from '@/core';
import { attempt } from '@/ui/actions';
import { confirm } from '@/ui/components/ConfirmSheet';
import { ListRow } from '@/ui/components/ListRow';
import { PrimaryButton } from '@/ui/components/PrimaryButton';
import { Text } from '@/ui/components/Text';
import { plural } from '@/ui/format';
import { heldConfirm } from '@/ui/held';
import { haptics } from '@/ui/haptics';
import { nav } from '@/ui/nav';
import { showToast } from '@/ui/overlay';
import { useColors } from '@/ui/theme';
import { DEVICE, hasFilePicker } from '@/ui/tv/tv';
import { ResultLine, RowIcon, Section, ToggleRow, type TestResult } from './parts';
import { setting } from './registry-pure';
import { SearchTarget } from './SearchTarget';
import { useSettingsStyles } from './styles';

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
export function AdminSection() {
  const styles = useSettingsStyles();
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

  /** Saves a token the server accepts, or one it can't be asked about now. One it refuses is not saved. */
  const save = async () => {
    if (checking) return;
    setChecking(true);
    setResult(null);
    const r = await checkAdmin(settings.serverUrl, token);
    setChecking(false);
    if (r.ok || !r.answered) settings.setAdminToken(token);
    if (r.ok) haptics.success();
    else haptics.warn();
    setResult(
      r.ok
        ? { ok: true, message: `Saved · uploads up to ${formatBytes(r.maxUploadBytes ?? 0)}` }
        : { ok: false, message: r.answered ? (r.error ?? 'Admin check failed') : `Saved, but not checked: ${r.error ?? 'the server did not answer'}` },
    );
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
    <Section>
      <ToggleRow
        setting="admin-mode"
        value={settings.adminMode}
        onChange={settings.setAdminMode}
      />
      {settings.adminMode ? (
        <>
          <Text variant="caption">
            The server’s ADMIN_TOKEN. Stored on this {DEVICE} and sent only with uploads, deletes and rescans.
          </Text>
          <SearchTarget id="admin-token">
            <TextInput
              disableFullscreenUI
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
              onSubmitEditing={() => void save()}
              style={styles.input}
            />
          </SearchTarget>
          {result ? <ResultLine result={result} /> : null}
          <View style={styles.buttons}>
            <PrimaryButton
              label="Save"
              icon="checkmark"
              onPress={() => void save()}
              loading={checking}
              disabled={!dirty}
              style={styles.flex}
            />
          </View>
          <View style={styles.adminLinks}>
            {fileStorageSupported && hasFilePicker ? (
              <SearchTarget id="upload-music">
                <ListRow
                  leading={<RowIcon name="cloud-upload-outline" />}
                  title={setting('upload-music').title}
                  subtitle={active ? `${plural(active, 'file')} in progress` : 'Audio files from this phone'}
                  chevron
                  onPress={nav.upload}
                />
              </SearchTarget>
            ) : null}
            <SearchTarget id="import-playlist">
              <ListRow
                leading={<RowIcon name="playlist-import" />}
                title={setting('import-playlist').title}
                subtitle={setting('import-playlist').caption}
                chevron
                onPress={nav.importPlaylist}
              />
            </SearchTarget>
            <SearchTarget id="duplicate-artists">
              <ListRow
                leading={<RowIcon name="person-outline" />}
                title={setting('duplicate-artists').title}
                subtitle={setting('duplicate-artists').caption}
                chevron
                onPress={nav.duplicates}
              />
            </SearchTarget>
            {/* Songs held back by the last scan (an unmounted drive?): rescanning shows them again, or asks to remove them. */}
            <SearchTarget id="rescan-library">
              <ListRow
                leading={<RowIcon name={held > 0 ? 'alert-circle-outline' : 'refresh'} color={held > 0 ? colors.warning : undefined} />}
                title={rescanning ? 'Rescanning…' : held > 0 ? 'Review missing songs' : setting('rescan-library').title}
                subtitle={held > 0 ? `${plural(held, 'song')} missing · rescan to review` : 'Finds files added to the music folder'}
                subtitleColor={held > 0 ? colors.warning : undefined}
                onPress={rescanning ? undefined : () => void rescan()}
              />
            </SearchTarget>
          </View>
        </>
      ) : null}
    </Section>
  );
}
