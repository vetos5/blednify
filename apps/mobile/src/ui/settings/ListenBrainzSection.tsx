import { SearchTarget } from '@/ui/settings/SearchTarget';
import { setting } from '@/ui/settings/registry-pure';
import { useState } from 'react';
import { TextInput, View } from 'react-native';

import { connectListenBrainz, disconnectListenBrainz, LB_TOKEN_URL, setListenBrainzEnabled, useListenBrainz } from '@/core';
import { errorMessage } from '@/ui/actions';
import { confirm } from '@/ui/components/ConfirmSheet';
import { Icon } from '@/ui/components/Icon';
import { ListRow } from '@/ui/components/ListRow';
import { PrimaryButton } from '@/ui/components/PrimaryButton';
import { Text } from '@/ui/components/Text';
import { plural } from '@/ui/format';
import { haptics } from '@/ui/haptics';
import { showToast } from '@/ui/overlay';
import { useColors } from '@/ui/theme';
import { openLink } from '@/ui/tv/open-link';
import { RowIcon, Section, ToggleRow } from './parts';
import { useSettingsStyles } from './styles';

/** Scrobbling to ListenBrainz: off until a user token is pasted. */
export function ListenBrainzSection() {
  const styles = useSettingsStyles();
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
      <Section setting="listenbrainz" icon="cloud-upload-outline">
        <Text variant="caption">
          Off unless you connect it. Sends the artist, title, album and length of each song you play, and when you played
          it, to your ListenBrainz account (listenbrainz.org). Nothing else, and nothing to your server.
        </Text>
        <PrimaryButton
          label="Get your token at listenbrainz.org"
          icon="open-outline"
          variant="surface"
          onPress={() => openLink(LB_TOKEN_URL)}
        />
        <SearchTarget id="listenbrainz-token">
          <TextInput
            disableFullscreenUI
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
        </SearchTarget>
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
    <Section setting="listenbrainz" icon="cloud-upload-outline">
      <ToggleRow
        setting="send-listens-to-listenbrainz"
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
        <SearchTarget id="disconnect"><ListRow leading={<RowIcon name="close-circle-outline" />} title={setting('disconnect').title} subtitle="Remove the token from this device" onPress={disconnect} /></SearchTarget>
      </View>
    </Section>
  );
}
