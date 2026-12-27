import { useState } from 'react';
import { Linking, Platform, Share, View } from 'react-native';

import { NOW_PLAYING_GUIDE_URL, setNowPlayingShared, useNowPlayingShare, useServerKind } from '@/core';
import { Icon } from '@/ui/components/Icon';
import { PrimaryButton } from '@/ui/components/PrimaryButton';
import { Text } from '@/ui/components/Text';
import { showToast } from '@/ui/overlay';
import { useColors } from '@/ui/theme';
import { isTv } from '@/ui/tv/tv';
import { Section, ToggleRow } from './parts';
import { useSettingsStyles } from './styles';

/** "Discord status": off by default, and only with a Blednify server, which passes the song to the user's computer. */
export function DiscordSection() {
  const styles = useSettingsStyles();
  const colors = useColors();
  const { on, code, problem } = useNowPlayingShare();
  const [shown, setShown] = useState(false);
  // Nobody types a code that long from a TV to a computer.
  if (useServerKind() !== 'blednify' || isTv) return null;

  const send = async () => {
    if (!code) return;
    try {
      if (Platform.OS === 'web') {
        await navigator.clipboard.writeText(code);
        showToast('Code copied', 'success');
      } else await Share.share({ message: code });
    } catch {
      setShown(true);
    }
  };

  return (
    <Section setting="discord" icon="radio-outline">
      <ToggleRow setting="discord-status" value={on} onChange={(v) => { setShown(false); setNowPlayingShared(v); }} />
      {on && problem ? (
        <View style={styles.result}>
          <Icon name="alert-circle" size={16} color={colors.danger} />
          <Text variant="caption" color={colors.danger} style={styles.flex}>{problem}</Text>
        </View>
      ) : null}
      {on ? (
        <>
          <Text variant="caption">
            Start the small Blednify program on the computer where Discord is open and give it this device’s code. Anyone with the
            code can see what plays here; turn the switch off and on for a new one.
          </Text>
          {shown && code ? <Text variant="caption" selectable>{code}</Text> : null}
          <PrimaryButton
            label={Platform.OS === 'web' ? 'Copy code' : 'Send code to my computer'}
            icon={Platform.OS === 'web' ? 'copy-outline' : 'share-outline'}
            onPress={() => void send()}
            disabled={!code}
          />
          <PrimaryButton label="Get the program" icon="open-outline" variant="surface" onPress={() => void Linking.openURL(NOW_PLAYING_GUIDE_URL)} />
        </>
      ) : null}
    </Section>
  );
}
