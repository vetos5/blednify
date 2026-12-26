import * as Linking from 'expo-linking';
import { useEffect, useState } from 'react';
import { Platform, Share, Switch, TextInput, View } from 'react-native';
import { useStore } from 'zustand';

import { leaveRoom, openRoom, restoreRoom, roomCommand, roomName, roomStore, setRoomNudge } from '@/core/rooms/client';
import { restoreCast } from '@/core/player/engine';
import { getServerBase, settingsStore } from '@/core/settings';
import { showSheet, showToast } from '@/ui/overlay';
import { makeStyles, radius, space, useColors } from '@/ui/theme';
import { SheetAction } from '../ActionSheet';
import { PrimaryButton } from '../PrimaryButton';
import QrCodeSvg from '../QrCodeSvg';
import { Text } from '../Text';

export function openRooms(invite?: { code: string; server: string }) {
  showSheet(<RoomsSheet invite={invite} />);
}

function readInvite(url: string) {
  try {
    const parsed = new URL(url);
    const code = parsed.searchParams.get('room') ?? '';
    if (!/^[A-F0-9]{6}$/.test(code)) return;
    const server = parsed.protocol === 'blednify:' ? parsed.searchParams.get('server') : parsed.origin;
    if (server && /^https?:\/\//.test(server)) openRooms({ code, server });
  } catch {
    // Unrelated app links are handled by the router.
  }
}

export function RoomLinks() {
  useEffect(() => {
    restoreRoom();
    void restoreCast(roomStore.getState().busy);
    if (Platform.OS === 'web' && typeof location !== 'undefined') readInvite(location.href);
    else void Linking.getInitialURL().then((url) => { if (url) readInvite(url); });
    const listener = Linking.addEventListener('url', ({ url }) => readInvite(url));
    const unsubscribe = roomStore.subscribe((state, prev) => {
      if (state.error && state.error !== prev.error && !state.busy) showToast(state.error);
    });
    return () => { listener.remove(); unsubscribe(); };
  }, []);
  return null;
}

export function RoomMenuEntry() {
  const enabled = useStore(settingsStore, (s) => s.serverKind === 'blednify' && !!s.serverUrl);
  return enabled ? <SheetAction icon="share-outline" label="Listen together" keepOpen onPress={() => openRooms()} /> : null;
}

export function RoomIndicator() {
  const code = useStore(roomStore, (s) => s.snapshot?.code);
  const colors = useColors();
  return code ? <Text variant="caption" color={colors.accentText} onPress={() => openRooms()}>Room {code}</Text> : null;
}


function RoomsSheet({ invite }: { invite?: { code: string; server: string } }) {
  const styles = useStyles();
  const colors = useColors();
  const view = useStore(roomStore, (s) => s);
  const configured = useStore(settingsStore, (s) => s.serverKind === 'blednify' && !!s.serverUrl);
  const [name, setName] = useState(roomName);
  const [code, setCode] = useState(invite?.code ?? '');
  const [copyLink, setCopyLink] = useState('');
  const snapshot = view.snapshot;
  const base = getServerBase();
  const host = view.id === snapshot?.host;
  const available = configured && (!invite || base === invite.server);
  const webLink = snapshot ? `${base}/?room=${snapshot.code}` : '';
  const appLink = snapshot ? `blednify:///?room=${snapshot.code}&server=${encodeURIComponent(base)}` : '';
  async function share(link: string) {
    try {
      if (Platform.OS === 'web') {
        if (navigator.share) await navigator.share({ url: link });
        else if (navigator.clipboard) {
          await navigator.clipboard.writeText(link);
          showToast('Link copied');
        } else setCopyLink(link);
      } else await Share.share({ message: link });
    } catch (e) {
      if (!(e instanceof Error && e.name === 'AbortError')) setCopyLink(link);
    }
  }
  return (
    <View style={styles.body}>
      <Text variant="heading">Listen together</Text>
      {view.error ? <Text accessibilityLiveRegion="polite" color={colors.danger}>{view.error}</Text> : null}
      {snapshot ? (
        <>
          <Text variant="title" selectable>{snapshot.code}</Text>
          <View style={styles.qr}><QrCodeSvg value={webLink} size={112} /></View>
          <View style={styles.row}>
            <PrimaryButton label="Share web link" variant="surface" onPress={() => void share(webLink)} />
            <PrimaryButton label="Share app link" variant="surface" onPress={() => void share(appLink)} />
          </View>
          {copyLink ? <Text selectable>{copyLink}</Text> : null}
          {snapshot.members.map((member) => (
            <View key={member.id} style={styles.row}>
              <Text>{member.name}{member.id === snapshot.host ? ' · Host' : ''}{member.id === view.id ? ' · You' : ''}</Text>
              {host && member.id !== view.id ? <PrimaryButton label="Remove" variant="surface" onPress={() => roomCommand({ type: 'kick', id: member.id })} /> : null}
            </View>
          ))}
          {host ? (
            <View style={styles.row}>
              <Text>Everyone can control</Text>
              <Switch accessibilityLabel="Everyone can control" value={snapshot.everyone} onValueChange={(everyone) => roomCommand({ type: 'permission', everyone })} />
            </View>
          ) : null}
          <Text variant="caption">Timing adjustment on this device · {view.nudge} ms</Text>
          <View style={styles.row}>
            <PrimaryButton label="−10 ms" variant="surface" onPress={() => setRoomNudge(view.nudge - 10)} />
            <PrimaryButton label="Reset" variant="surface" onPress={() => setRoomNudge(0)} />
            <PrimaryButton label="+10 ms" variant="surface" onPress={() => setRoomNudge(view.nudge + 10)} />
          </View>
          <PrimaryButton label="Leave room" variant="surface" onPress={() => leaveRoom()} />
        </>
      ) : available ? (
        <>
          {!roomName() ? <TextInput accessibilityLabel="Your name" placeholder="Your name" placeholderTextColor={colors.textTertiary} value={name} onChangeText={setName} maxLength={40} style={styles.input} /> : null}
          {!invite ? <PrimaryButton label="Start room" disabled={view.busy || !name.trim()} onPress={() => openRoom('create', name)} /> : null}
          <TextInput accessibilityLabel="Room code" placeholder="Room code" placeholderTextColor={colors.textTertiary} value={code} onChangeText={setCode} maxLength={6} autoCapitalize="characters" autoCorrect={false} style={styles.input} />
          <PrimaryButton label="Join room" disabled={view.busy || !name.trim() || code.trim().length !== 6} onPress={() => openRoom('join', name, code)} />
          {view.busy ? <Text>Connecting…</Text> : null}
        </>
      ) : <Text>{invite ? `Connect to ${invite.server} in Server settings to join this room.` : 'Connect to a Blednify server first.'}</Text>}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  body: { padding: space.lg, gap: space.md },
  input: { backgroundColor: colors.surface2, color: colors.text, padding: space.md, borderRadius: radius.md, minHeight: 48 },
  qr: { alignSelf: 'flex-start' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap', justifyContent: 'space-between' },
}));
