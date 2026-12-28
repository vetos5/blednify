import * as Linking from 'expo-linking';
import { useEffect, useState } from 'react';
import { Platform, Share, TextInput, View } from 'react-native';
import { useStore } from 'zustand';

import { leaveRoom, openRoom, restoreRoom, roomCommand, roomName, roomStore, setRoomNudge } from '@/core/rooms/client';
import { restoreCast } from '@/core/player/engine';
import { getServerBase, settingsStore } from '@/core/settings';
import { showSheet, showToast } from '@/ui/overlay';
import { SwitchRow } from '@/ui/settings/parts';
import { useIsWide } from '@/ui/layout';
import { makeStyles, radius, space, useColors } from '@/ui/theme';
import { SheetAction, SheetHeader } from '../ActionSheet';
import { Icon } from '../Icon';
import { IconButton } from '../IconButton';
import { PrimaryButton } from '../PrimaryButton';
import QrCodeSvg from '../QrCodeSvg';
import { Text } from '../Text';
import { TV_FIRST } from '@/ui/tv/FocusScope';
import { isTv } from '@/ui/tv/tv';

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
      if (state.error && state.error !== prev.error && !state.busy && !sheetOpen) showToast(state.error);
    });
    return () => { listener.remove(); unsubscribe(); };
  }, []);
  return null;
}

export function RoomMenuEntry() {
  const enabled = useStore(settingsStore, (s) => s.serverKind === 'blednify' && !!s.serverUrl);
  return enabled ? <SheetAction icon="people-outline" label="Listen together" keepOpen onPress={() => openRooms()} /> : null;
}

export function RoomIndicator() {
  const code = useStore(roomStore, (s) => s.snapshot?.code);
  const colors = useColors();
  return code ? <Text variant="caption" color={colors.accentText} onPress={() => openRooms()}>Room {code}</Text> : null;
}


/** The sheet shows the room's error itself: no toast on top of it. */
let sheetOpen = false;

function RoomsSheet({ invite }: { invite?: { code: string; server: string } }) {
  const styles = useStyles();
  const colors = useColors();
  // The wide layout shows this in a dialog of the buttons' own surface color: they need an outline to be seen there.
  const secondary = useIsWide() ? 'outline' : 'surface';
  const view = useStore(roomStore, (s) => s);
  const configured = useStore(settingsStore, (s) => s.serverKind === 'blednify' && !!s.serverUrl);
  const [name, setName] = useState(roomName);
  const [code, setCode] = useState(invite?.code ?? '');
  const [copyText, setCopyText] = useState('');
  const [tuning, setTuning] = useState(false);
  useEffect(() => {
    sheetOpen = true;
    return () => { sheetOpen = false; };
  }, []);
  const snapshot = view.snapshot;
  const base = getServerBase();
  const host = view.id === snapshot?.host;
  const available = configured && (!invite || base === invite.server);
  const webLink = snapshot ? `${base}/?room=${snapshot.code}` : '';
  const appLink = snapshot ? `blednify:///?room=${snapshot.code}&server=${encodeURIComponent(base)}` : '';
  // Both links in one message: the web one opens anywhere, the other goes straight to the app.
  const inviteText = `Listen with me on Blednify: ${webLink}\nIn the app: ${appLink}`;
  async function invitePeople() {
    try {
      if (Platform.OS === 'web') {
        if (navigator.share) await navigator.share({ text: inviteText });
        else if (navigator.clipboard) {
          await navigator.clipboard.writeText(inviteText);
          showToast('Invite copied');
        } else setCopyText(inviteText);
      } else await Share.share({ message: inviteText });
    } catch (e) {
      if (!(e instanceof Error && e.name === 'AbortError')) setCopyText(inviteText);
    }
  }
  // Trying again can't help until the server is updated.
  const outdated = !!view.error?.startsWith('Update your server');
  const members = snapshot?.members.length ?? 0;
  return (
    <View>
      <SheetHeader title="Listen together" subtitle={snapshot ? (members > 1 ? `${members} people in the room` : 'Waiting for others') : 'The same music at the same time'} />
      <View style={styles.body}>
        {view.error ? <Text accessibilityLiveRegion="polite" color={colors.danger}>{view.error}</Text> : null}
        {snapshot ? (
          <>
            <View style={styles.row}>
              <View style={styles.qr}><QrCodeSvg value={webLink} size={104} /></View>
              <View style={styles.flex}>
                <Text variant="caption">Room code</Text>
                <Text variant="title" selectable={!isTv} style={styles.code}>{snapshot.code}</Text>
                <Text variant="caption">{isTv ? 'Scan it, or enter the code.' : 'Scan it, or send an invite.'}</Text>
              </View>
            </View>
            {isTv ? null : <PrimaryButton label="Send invite" icon="share-outline" variant={secondary} onPress={() => void invitePeople()} />}
            {copyText ? <Text selectable>{copyText}</Text> : null}
            <Text variant="micro">IN THE ROOM</Text>
            <View>
              {snapshot.members.map((member) => {
                const role = [member.id === view.id ? 'You' : '', member.id === snapshot.host ? 'Host' : ''].filter(Boolean).join(' · ');
                return (
                  <View key={member.id} style={styles.member}>
                    <View style={styles.avatar}><Icon name="person-outline" size={18} color={colors.textSecondary} /></View>
                    <View style={styles.flex}>
                      <Text variant="bodyStrong" numberOfLines={1}>{member.name}</Text>
                      {role ? <Text variant="caption">{role}</Text> : null}
                    </View>
                    {host && member.id !== view.id ? <IconButton icon="close" label={`Remove ${member.name}`} onPress={() => roomCommand({ type: 'kick', id: member.id })} /> : null}
                  </View>
                );
              })}
            </View>
            {host ? (
              <SwitchRow title="Everyone can control" caption="Anyone here can pause, skip and add songs." value={snapshot.everyone}
                onChange={(everyone) => roomCommand({ type: 'permission', everyone })} />
            ) : null}
            {tuning ? (
            <>
            <View style={styles.row}>
              <Text variant="bodyStrong" style={styles.flex}>Timing on this device</Text>
              <Text variant="mono">{view.nudge} ms</Text>
            </View>
            <Text variant="caption" style={styles.under}>Press + if this device sounds behind the others, − if it runs ahead.</Text>
            <View style={styles.row}>
              <PrimaryButton label="−10 ms" variant={secondary} style={styles.flex} onPress={() => setRoomNudge(view.nudge - 10)} />
              <PrimaryButton label="Reset" variant={secondary} style={styles.flex} onPress={() => setRoomNudge(0)} />
              {/* On a TV the button that opened this is gone: the remote lands here, not on the switch above. */}
              <PrimaryButton nativeID={TV_FIRST} label="+10 ms" variant={secondary} style={styles.flex} onPress={() => setRoomNudge(view.nudge + 10)} />
            </View>
            </>
            ) : (
              <PrimaryButton label="Out of sync? Adjust timing" icon="time-outline" variant={secondary} onPress={() => setTuning(true)} />
            )}
          </>
        ) : available ? (
          <>
            <Text variant="micro">YOUR NAME</Text>
            <TextInput accessibilityLabel="Your name" placeholder="Guest" placeholderTextColor={colors.textTertiary} selectionColor={colors.accent} value={name} onChangeText={setName} maxLength={40} style={styles.input} />
            <Text variant="caption" style={styles.under}>Only people in the room see it. No account.</Text>
            {!invite ? <PrimaryButton label="Start room" icon="radio-outline" disabled={view.busy || outdated} onPress={() => openRoom('create', name)} /> : null}
            <View style={styles.row}>
              <TextInput accessibilityLabel="Room code" placeholder="Room code" placeholderTextColor={colors.textTertiary} selectionColor={colors.accent} value={code} onChangeText={setCode} maxLength={6} autoCapitalize="characters" autoCorrect={false} style={[styles.input, styles.flex]} />
              <PrimaryButton label="Join room" variant={invite ? 'accent' : secondary} disabled={view.busy || outdated || code.trim().length !== 6} onPress={() => openRoom('join', name, code)} />
            </View>
            {view.busy ? <Text variant="caption">Connecting…</Text> : null}
          </>
        ) : <Text>{invite ? `Connect to ${invite.server} in Server settings to join this room.` : 'Connect to a Blednify server first.'}</Text>}
      </View>
      {snapshot ? <SheetAction icon="close-circle-outline" label="Leave room" destructive keepOpen onPress={() => leaveRoom()} /> : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  body: { paddingHorizontal: space.xl, paddingTop: space.sm, paddingBottom: space.md, gap: space.md },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    paddingHorizontal: space.lg,
    color: colors.text,
    fontSize: 17,
    fontWeight: '600',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  flex: { flex: 1, minWidth: 0 },
  under: { marginTop: -space.sm },
  qr: { borderRadius: radius.sm, overflow: 'hidden' },
  code: { letterSpacing: 3 },
  member: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 52 },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface2 },
}));
