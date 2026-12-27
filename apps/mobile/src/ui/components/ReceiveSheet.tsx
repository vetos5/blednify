import { useEffect, useState } from 'react';
import { PermissionsAndroid, View } from 'react-native';

import { receiver, type Connection } from '@/core/import/receive';
import { randomId } from '@/core/util';
import { useOverlay } from '../overlay';
import { makeStyles } from '../theme';
import { isTv } from '../tv/tv';
import { SheetAction, SheetHeader } from './ActionSheet';
import QrCodeSvg from './QrCodeSvg';
import { Text } from './Text';

const noLan = 'Connect to Wi-Fi or Ethernet and turn off any VPN, then try again.';

export function ReceiveSheet() {
  const styles = useStyles();
  const open = useOverlay((s) => !!s.sheet);
  const [state, setState] = useState<Connection | string>('Starting…');
  useEffect(() => {
    const native = receiver;
    if (!native || !open) return;
    const id = randomId();
    let live = true;
    const sub = native.addListener('stopped', (event) => {
      if (event.id === id) setState(event.reason === 'idle' ? 'Stopped after 10 minutes of inactivity.' : noLan);
    });
    async function start() {
      if (!native) return;
      if (native.requiresPermission()) {
        const permission = 'android.permission.ACCESS_LOCAL_NETWORK' as Parameters<typeof PermissionsAndroid.request>[0];
        if (await PermissionsAndroid.request(permission) !== PermissionsAndroid.RESULTS.GRANTED) {
          setState('Allow local network access to receive music.');
          return;
        }
      }
      if (!live) return;
      const connection = await native.start(id);
      if (live) setState(connection ?? noLan);
      else await native.stop(id);
    }
    void start().catch(() => setState('Could not start receiving. Close and try again.'));
    return () => {
      live = false;
      sub.remove();
      void native.stop(id);
    };
  }, [open]);

  return (
    <>
      <SheetHeader title="Receive over Wi-Fi" />
      <View style={styles.content}>
        {typeof state === 'string' ? <Text>{state}</Text> : <>
          <Text style={styles.center}>On the same network, open this address in a browser and enter the code, or scan the QR code.</Text>
          <View style={styles.pairing}>
            <View style={styles.details}>
              <Text selectable={!isTv} variant="subheading" style={styles.center}>{state.url}</Text>
              <Text selectable={!isTv} variant="title" style={styles.code}>{state.code}</Text>
            </View>
            <QrCodeSvg value={state.url + '#' + state.code} size={isTv ? 128 : 164} />
          </View>
          <Text variant="caption" style={styles.center}>Keep this open while sending. Stops after 10 idle minutes.</Text>
          <Text variant="caption" style={styles.center}>HTTP is unencrypted. Use a trusted network.</Text>
        </>}
      </View>
      <SheetAction icon="close" label={typeof state === 'string' ? 'Close' : 'Stop receiving'} onPress={() => {}} />
    </>
  );
}

const useStyles = makeStyles((colors) => ({
  content: { alignItems: 'center', padding: 18, gap: 12 },
  pairing: { flexDirection: isTv ? 'row' : 'column', alignItems: 'center', gap: 12 },
  details: { alignItems: 'center', gap: 8, flexShrink: 1 },
  center: { textAlign: 'center' },
  code: { color: colors.accentText, letterSpacing: 5 },
}));
