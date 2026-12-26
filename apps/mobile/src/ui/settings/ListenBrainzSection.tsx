import { SearchTarget } from '@/ui/settings/SearchTarget';
import { setting } from '@/ui/settings/registry-pure';
import { useState } from 'react';
import { Linking, TextInput, View } from 'react-native';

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
import { RowIcon, Section, ToggleRow } from './parts';
import { useSettingsStyles } from './styles';
import { t, tn } from '@/i18n';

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
      showToast(t('Connected to ListenBrainz as {user}', { user }), 'success');
    } catch (e) {
      setError(errorMessage(e));
      haptics.warn();
    } finally {
      setBusy(false);
    }
  };

  const disconnect = () =>
    confirm({
      title: t('Disconnect ListenBrainz?'),
      message:
        (lb.pending
          ? tn('The token is removed from this device and the unsent {count} listen is dropped.', 'The token is removed from this device and the unsent {count} listens are dropped.', lb.pending)
          : t('The token is removed from this device.')) +
        ' ' +
        t('Listens already on ListenBrainz stay there.'),
      confirmLabel: t('Disconnect'),
      destructive: true,
      onConfirm: () => {
        disconnectListenBrainz();
        showToast(t('ListenBrainz disconnected'), 'success');
      },
    });

  if (!lb.user) {
    return (
      <Section setting="listenbrainz" icon="cloud-upload-outline">
        <Text variant="caption">
          {t('Off unless you connect it. Sends the artist, title, album and length of each song you play, and when you played it, to your ListenBrainz account (listenbrainz.org). Nothing else, and nothing to your server.')}
        </Text>
        <PrimaryButton
          label={t('Get your token at listenbrainz.org')}
          icon="open-outline"
          variant="surface"
          onPress={() => void Linking.openURL(LB_TOKEN_URL)}
        />
        <SearchTarget id="listenbrainz-token">
          <TextInput
            value={token}
            onChangeText={(v) => {
              setToken(v);
              setError(null);
            }}
            placeholder={t('ListenBrainz user token')}
            accessibilityLabel={t('ListenBrainz user token')}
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
        <PrimaryButton label={t('Connect')} icon="link-outline" onPress={() => void connect()} loading={busy} disabled={!token.trim()} />
      </Section>
    );
  }

  return (
    <Section setting="listenbrainz" icon="cloud-upload-outline">
      <ToggleRow
        setting="send-listens-to-listenbrainz"
        caption={t('As {user}. Sends the artist, title, album and length of each song you play, and when, nothing else.', { user: lb.user })}
        value={lb.enabled}
        onChange={setListenBrainzEnabled}
      />
      {lb.rejected ? (
        <View style={styles.result}>
          <Icon name="alert-circle" size={16} color={colors.danger} />
          <Text variant="caption" color={colors.danger} style={styles.flex}>
            {t('ListenBrainz refused the token. Disconnect and paste a new one; listens wait here until then.')}
          </Text>
        </View>
      ) : lb.enabled && lb.pending ? (
        <View style={styles.result}>
          <Icon name="time-outline" size={16} color={colors.textSecondary} />
          <Text variant="caption" style={styles.flex}>
            {tn('{count} listen waiting to be sent', '{count} listens waiting to be sent', lb.pending)}
          </Text>
        </View>
      ) : null}
      <View style={styles.adminLinks}>
        <SearchTarget id="disconnect"><ListRow leading={<RowIcon name="close-circle-outline" />} title={setting('disconnect').title} subtitle={t('Remove the token from this device')} onPress={disconnect} /></SearchTarget>
      </View>
    </Section>
  );
}
