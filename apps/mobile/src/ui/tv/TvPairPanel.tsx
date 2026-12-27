/**
 * "Set up with your phone": a QR code and, beside it, the same address and code to type. The page behind it runs only
 * while this panel is on screen (see pair-pure.ts for what it accepts).
 */
import { getRandomBytes } from 'expo-crypto';
import { useIsFocused } from 'expo-router';
import { getIpAddressAsync } from 'expo-network';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { normalizeServerUrl, saveConnection, serverUrlProblem, testServer } from '@/core';
import { errorMessage } from '@/ui/actions';
import QrCodeSvg from '@/ui/components/QrCodeSvg';
import { Text } from '@/ui/components/Text';
import { showToast } from '@/ui/overlay';
import { makeStyles, radius, space, useColors } from '@/ui/theme';

import { formatCode, judgePair, PAIR_PAGE, PAIR_TTL_MS, pairCode, pairUrl, reachableIp, type PairFields, type PairSession } from './pair-pure';
import { tvNative } from './tv';

/** Checks the server the phone named and saves it, as the Server page's Save would. */
async function connect({ kind, url, token, user, password }: PairFields): Promise<{ ok: boolean; message: string }> {
  const target = normalizeServerUrl(url);
  const problem = serverUrlProblem(target);
  if (problem) return { ok: false, message: problem };
  const test = await testServer(target, kind === 'blednify' ? token : '', kind === 'blednify' ? undefined : { user, password, kind });
  if (!test.ok) return { ok: false, message: test.error ?? 'The TV could not reach that server.' };
  if (test.kind && test.kind !== 'blednify' && !test.subsonic && !test.jellyfin) {
    return { ok: false, message: 'That server asks for a username and password: pick its kind above.' };
  }
  const login = !!(test.subsonic || test.jellyfin);
  saveConnection(target, login ? '' : token, test.subsonic ?? null, test.jellyfin ?? null, null);
  return { ok: true, message: 'Connected. The rest is on the TV.' };
}

/** One server at a time: a panel going away must not stop the one that just took over. */
let owner = 0;

type Shown = { url: string; qr: string; code: string } | { error: string } | null;

function usePairing(active: boolean, onPaired?: () => void): Shown {
  const [shown, setShown] = useState<Shown>(null);
  const paired = useRef(onPaired);
  useEffect(() => {
    paired.current = onPaired;
  });
  /** Goes up when a code expires or was guessed at too often: a new page with a new one. */
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (!active || !tvNative) return;
    const mine = ++owner;
    let live = true;
    let busy = false;
    const session: PairSession = { code: pairCode(getRandomBytes(64)), expiresAt: Date.now() + PAIR_TTL_MS, failures: 0 };
    const renew = () => live && setRound((r) => r + 1);
    const timer = setTimeout(renew, PAIR_TTL_MS);
    let used = false;

    const sub = tvNative.addListener('onPair', ({ id, body }) => {
      const answer = (status: number, message: string) => tvNative?.answerPairing(id, status, JSON.stringify({ message }));
      if (used || busy) return answer(409, used ? 'This code was already used.' : 'The TV is still connecting.');
      const verdict = judgePair(session, body, Date.now());
      if (!verdict.ok) {
        session.failures = verdict.failures;
        answer(verdict.status, verdict.message);
        if (verdict.renew) setTimeout(renew, 500);
        return;
      }
      busy = true;
      void connect(verdict.fields)
        .catch((e: unknown) => ({ ok: false, message: errorMessage(e) }))
        .then((result) => {
          busy = false;
          used = result.ok;
          answer(result.ok ? 200 : 422, result.message);
          if (result.ok) {
            showToast('Server saved', 'success');
            paired.current?.();
          }
        });
    });

    void (async () => {
      const ip = reachableIp(await getIpAddressAsync().catch(() => null));
      if (!ip) {
        if (live) setShown({ error: 'Connect the TV to your network to set it up from a phone.' });
        return;
      }
      const port = await tvNative!.startPairing(PAIR_PAGE);
      if (live) setShown({ url: pairUrl(ip, port), qr: pairUrl(ip, port, session.code), code: session.code });
    })().catch((e: unknown) => live && setShown({ error: errorMessage(e) }));

    return () => {
      live = false;
      clearTimeout(timer);
      sub.remove();
      setShown(null);
      // The answer just sent still needs its moment to leave.
      setTimeout(() => {
        if (owner === mine) tvNative?.stopPairing();
      }, 1000);
    };
  }, [active, round]);

  return shown;
}

export function TvPairPanel({ onPaired }: { onPaired?: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  const shown = usePairing(useIsFocused(), onPaired);
  return (
    <View style={styles.panel}>
      <View style={styles.code}>{shown && 'qr' in shown ? <QrCodeSvg value={shown.qr} size={QR} /> : null}</View>
      <View style={styles.words}>
        <Text variant="subheading">Set up with your phone</Text>
        {shown && 'error' in shown ? (
          <Text variant="body" color={colors.textSecondary}>
            {shown.error}
          </Text>
        ) : (
          <>
            <Text variant="body" color={colors.textSecondary}>
              On the same Wi-Fi, scan the code with your phone’s camera, or open
            </Text>
            <Text variant="bodyStrong">{shown ? shown.url.replace('http://', '').replace(/\/$/, '') : '…'}</Text>
            <Text variant="body" color={colors.textSecondary}>
              and enter
            </Text>
            <Text variant="title" color={colors.accentText}>
              {shown ? formatCode(shown.code) : '…'}
            </Text>
          </>
        )}
      </View>
    </View>
  );
}

const QR = 160;

const useStyles = makeStyles((colors) => ({
  panel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xl,
    padding: space.xl,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
  },
  code: { width: QR, height: QR, borderRadius: radius.sm, overflow: 'hidden', backgroundColor: colors.surface2 },
  words: { width: 300, gap: space.xs },
}));
