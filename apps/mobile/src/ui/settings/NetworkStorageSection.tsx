import { useState } from 'react';
import { TextInput, View } from 'react-native';

import { useNetworkSources } from '@/core/sources/runtime';
import { cancelSourceScan, removeSource, saveSource, scanSource, testSource } from '@/core/sources/scan';
import { errorMessage, type StorageSource } from '@/core/sources/storage-pure';
import { randomId } from '@/core/util';
import { SheetAction, SheetHeader } from '@/ui/components/ActionSheet';
import { confirm } from '@/ui/components/ConfirmSheet';
import { ListRow } from '@/ui/components/ListRow';
import { PrimaryButton } from '@/ui/components/PrimaryButton';
import { Segmented } from '@/ui/components/Segmented';
import { Text } from '@/ui/components/Text';
import { showSheet, showToast } from '@/ui/overlay';
import { useColors } from '@/ui/theme';
import { NoteRow, ResultLine, RowIcon, Section, type TestResult } from './parts';
import { useSettingsStyles } from './styles';
import { SearchTarget } from './SearchTarget';

const protocols = [{ value: 'smb', label: 'SMB' }, { value: 'dav', label: 'WebDAV' }] as const;
const blank = (): StorageSource => ({
  id: randomId(), name: '', protocol: 'smb', address: '', port: 445, share: '', folder: '', user: '', allowHttp: false,
});

export function NetworkStorageSection() {
  const { sources, status, progress } = useNetworkSources();
  const [edit, setEdit] = useState<StorageSource | null>(null);
  return (
    <SearchTarget id="network-storage">
      <Section setting="network-storage" icon="server-outline" anchor={false}>
        {edit ? <SourceForm key={edit.id} source={edit} saved={sources.some((s) => s.id === edit.id)} close={() => setEdit(null)} /> : (
          <>
            {sources.length === 0 ? <NoteRow title="No network storage" caption="Add an SMB share or WebDAV folder to stream music from it." /> : null}
            {sources.map((source) => {
              const done = progress[source.id];
              const state = status[source.id];
              const caption = done !== undefined ? `Scanning · ${done} ${done === 1 ? 'song' : 'songs'} checked`
                : state === 'online' ? 'Connected'
                : state ? errorMessage(state) : 'Checking connection…';
              return (
                <ListRow key={source.id} title={source.name} subtitle={caption} leading={<RowIcon name="server-outline" />}
                  onPress={() => showSheet(
                    <>
                      <SheetHeader title={source.name} />
                      {done !== undefined ? (
                        <SheetAction icon="close" label="Cancel scan" onPress={() => cancelSourceScan(source.id)} />
                      ) : (
                        <>
                          <SheetAction icon="refresh" label="Rescan" onPress={() => void scanSource(source.id)} />
                          <SheetAction icon="pencil-outline" label="Edit" onPress={() => setEdit(source)} />
                          <SheetAction icon="trash-outline" label="Remove" destructive onPress={() => confirm({
                            title: 'Remove network storage?',
                            message: 'Its songs and downloaded copies will be removed from your library.',
                            confirmLabel: 'Remove',
                            onConfirm: () => void removeSource(source.id).catch(() => showToast('Could not remove network storage', 'error')),
                          })} />
                        </>
                      )}
                    </>,
                  )} />
              );
            })}
            <PrimaryButton label="Add network storage" icon="add" onPress={() => setEdit(blank())} />
          </>
        )}
      </Section>
    </SearchTarget>
  );
}

function SourceForm({ source, saved, close }: { source: StorageSource; saved: boolean; close(): void }) {
  const styles = useSettingsStyles();
  const colors = useColors();
  const [draft, setDraft] = useState(source);
  const [password, setPassword] = useState('');
  const [port, setPort] = useState(String(source.port));
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<TestResult>(null);
  const cleartext = draft.protocol === 'dav' && /^http:\/\//i.test(draft.address.trim());
  const fields: { label: string; key: 'name' | 'address' | 'share' | 'folder' | 'user'; placeholder?: string }[] = [
    { label: 'Name', key: 'name', placeholder: 'Optional' },
    draft.protocol === 'smb' ? { label: 'Host', key: 'address', placeholder: 'nas.local' }
      : { label: 'WebDAV URL', key: 'address', placeholder: 'https://nas.local/dav/' },
    ...(draft.protocol === 'smb' ? [{ label: 'Share name', key: 'share' as const, placeholder: 'Music' }] : []),
    { label: 'Folder', key: 'folder', placeholder: 'Optional' },
    { label: 'Username', key: 'user' },
  ];
  // A result describes what was in the form when it was tested.
  function change(patch: Partial<StorageSource>) {
    setResult(null);
    setDraft((s) => ({ ...s, ...patch }));
  }
  async function run(save: boolean, allowHttp: boolean) {
    setBusy(true);
    setResult(null);
    const settings = { ...draft, port: Number(port), allowHttp };
    const login = saved && !password && draft.user === source.user ? undefined : password;
    try {
      if (save) {
        await saveSource(settings, login);
        close();
      } else {
        await testSource(settings, login);
        setResult({ ok: true, message: 'Connection works.' });
      }
    } catch (error) {
      const code = error instanceof Error ? error.message : 'network';
      // Validation errors are authored locally. Native errors are fixed codes and never expose URLs or passwords.
      setResult({ ok: false, message: /^(Enter |Confirm |Wait |Could not save )/.test(code) ? code : errorMessage(code) });
    } finally { setBusy(false); }
  }
  function submit(save: boolean) {
    if (cleartext && !draft.allowHttp) {
      confirm({
        title: 'Use unencrypted WebDAV?',
        message: 'Anyone who can watch this connection may see your password and music. Use HTTP only on a trusted local network.',
        confirmLabel: 'Allow HTTP',
        onConfirm: () => {
          setDraft((s) => ({ ...s, allowHttp: true }));
          void run(save, true);
        },
      });
    } else void run(save, cleartext && draft.allowHttp);
  }

  return (
    <SearchTarget id="network-storage">
      <Segmented label="Protocol" options={protocols} value={draft.protocol} onChange={(protocol) => change({ protocol, allowHttp: false })} />
      {fields.map(({ label, key, placeholder }) => (
        <View key={key} style={styles.fieldHead}>
          <Text variant="caption">{label}</Text>
          <TextInput style={styles.input} value={draft[key]} accessibilityLabel={label}
            placeholder={placeholder} placeholderTextColor={colors.textTertiary} autoCapitalize="none" autoCorrect={false}
            editable={!busy} onChangeText={(value) => change({ [key]: value, ...(key === 'address' ? { allowHttp: false } : {}) })} />
        </View>
      ))}
      {draft.protocol === 'smb' ? (
        <View style={styles.fieldHead}>
          <Text variant="caption">Port</Text>
          <TextInput style={styles.input} value={port} onChangeText={(value) => { setResult(null); setPort(value); }} keyboardType="number-pad" accessibilityLabel="Port" editable={!busy} />
        </View>
      ) : null}
      <View style={styles.fieldHead}>
        <Text variant="caption">Password</Text>
        <TextInput style={styles.input} value={password} onChangeText={(value) => { setResult(null); setPassword(value); }} editable={!busy} secureTextEntry
          placeholder={saved ? 'Leave blank to keep the saved password' : undefined} placeholderTextColor={colors.textTertiary}
          accessibilityLabel="Password" autoCapitalize="none" autoCorrect={false} />
      </View>
      {result ? <ResultLine result={result} /> : null}
      <PrimaryButton label={busy ? 'Connecting…' : 'Test connection'} disabled={busy} variant="surface" onPress={() => submit(false)} />
      <PrimaryButton label="Save and scan" disabled={busy} onPress={() => submit(true)} />
      <PrimaryButton label="Cancel" variant="surface" disabled={busy} onPress={close} />
    </SearchTarget>
  );
}
