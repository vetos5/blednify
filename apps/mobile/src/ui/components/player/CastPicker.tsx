import { useEffect } from 'react';
import { PermissionsAndroid, View } from 'react-native';
import { useStore } from 'zustand';

import { castStore, discoverCast, nativeCast, setCastVolume } from '@/core/player/cast';
import { selectCastDevice, stopCasting } from '@/core/player/engine';
import { roomStore } from '@/core/rooms/client';
import { showSheet, useOverlay } from '@/ui/overlay';
import { RangeSlider } from '@/ui/settings/RangeSlider';
import { makeStyles, space, useColors } from '@/ui/theme';

import { SheetAction, SheetScrollView } from '../ActionSheet';
import { IconButton } from '../IconButton';
import { Text } from '../Text';

const open = () => showSheet(<CastPicker />);

export function CastButton() {
  const name = useStore(castStore, (s) => s.name);
  return nativeCast ? <IconButton icon="tv-outline" label={name ? `Playing on ${name}` : 'Audio output'} onPress={open} /> : null;
}

export function CastMenuEntry() {
  return nativeCast ? <SheetAction icon="tv-outline" label="Audio output" keepOpen onPress={open} /> : null;
}

export function CastLabel() {
  const name = useStore(castStore, (s) => s.name);
  return name ? <Text variant="micro" numberOfLines={1}>Playing on {name}</Text> : null;
}

function CastPicker() {
  const styles = useStyles();
  const colors = useColors();
  const { devices, name, busy, error, volume } = useStore(castStore, (s) => s);
  const inRoom = useStore(roomStore, (s) => !!s.snapshot || s.busy);
  const open = useStore(useOverlay, (s) => s.sheet?.content != null);
  useEffect(() => !open || inRoom ? undefined : discoverCast(async () => {
    const permission = 'android.permission.ACCESS_LOCAL_NETWORK' as Parameters<typeof PermissionsAndroid.request>[0];
    return await PermissionsAndroid.request(permission) === PermissionsAndroid.RESULTS.GRANTED;
  }), [inRoom, open]);
  return (
    <SheetScrollView>
      <View style={styles.body}>
        <Text variant="heading">Audio output</Text>
        {inRoom ? <Text>Leave the listening room before casting.</Text> : null}
        {error ? <Text color={colors.danger} accessibilityLiveRegion="polite">{error}</Text> : null}
        <SheetAction icon="phone-portrait-outline" label={name ? 'This phone' : 'This phone · current output'}
          keepOpen onPress={() => { if (!busy && name) void stopCasting(); }} />
        {busy ? <Text variant="caption" accessibilityLiveRegion="polite">Changing output…</Text> : null}
        {!inRoom && !error && !devices.length && !name ? <Text variant="caption">Looking for Cast devices…</Text> : null}
        {!inRoom ? devices.map((device) => (
          <SheetAction key={device.id} keepOpen icon="tv-outline" label={device.name}
            onPress={() => { if (!busy && device.name !== name) void selectCastDevice(device, inRoom); }} />
        )) : null}
        {name ? (
          <>
            <Text variant="caption">Playing on {name}</Text>
            <RangeSlider label="Cast volume" value={volume} min={0} max={1} step={0.02}
              format={(v) => `${Math.round(v * 100)}%`} onCommit={(v) => void setCastVolume(v)} />
            <SheetAction icon="stop" label="Stop casting" keepOpen onPress={() => { if (!busy) void stopCasting(); }} />
          </>
        ) : null}
      </View>
    </SheetScrollView>
  );
}

const useStyles = makeStyles(() => ({ body: { paddingHorizontal: space.lg, paddingBottom: space.lg, gap: space.sm } }));
