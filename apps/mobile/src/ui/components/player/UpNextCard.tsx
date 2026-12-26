import { Pressable, StyleSheet, View } from 'react-native';

import { nextUp, player, usePlayer } from '@/core';
import { Artwork } from '@/ui/components/Artwork';
import { Icon } from '@/ui/components/Icon';
import { SilverWindow, useSilverWindows } from '@/ui/components/SilverWindow';
import { Text } from '@/ui/components/Text';
import { haptics } from '@/ui/haptics';
import { nav } from '@/ui/nav';
import { makeStyles, radius, space, useColors } from '@/ui/theme';
import { useSurfaceFinish } from '../../chrome';
import { spokenLabel } from '../../a11y';
import { t } from '@/i18n';

export function UpNextCard() {
  return (
    <SilverWindow title={t('Up next')}>
      <UpNext inWindow={useSilverWindows()} />
    </SilverWindow>
  );
}

/** `inWindow`: the Silver window around it draws the card and the title. */
function UpNext({ inWindow }: { inWindow: boolean }) {
  const styles = useStyles();
  const finish = useSurfaceFinish();
  const colors = useColors();
  const queue = usePlayer((s) => s.queue);
  const index = usePlayer((s) => s.index);
  const repeatAll = usePlayer((s) => s.repeat === 'all');

  // The next four in play order; with repeat all the head of the queue follows the last song.
  const upNext = nextUp(index, queue.length, repeatAll, 4).map((i) => ({ track: queue[i], queueIndex: i }));

  const openQueue = () => {
    haptics.tap();
    nav.queue();
  };

  const handleJump = (targetIndex: number) => {
    haptics.tap();
    player.jumpTo(targetIndex);
  };

  return (
    <View style={inWindow ? styles.inWindow : [styles.card, finish]}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          {inWindow ? null : (
            <Text variant="subheading" style={styles.title}>
              {t('Up next')}
            </Text>
          )}
          {upNext.length > 0 ? (
            <Text variant="caption" color={colors.textSecondary}>
              {inWindow ? '' : '· '}
              {repeatAll ? t('{n} on repeat', { n: queue.length - 1 }) : t('{n} in queue', { n: queue.length - 1 - index })}
            </Text>
          ) : null}
        </View>
        <Pressable
          onPress={openQueue}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={t('Open queue')}
          style={({ pressed }) => [styles.linkPressable, pressed && styles.pressed]}>
          <Text variant="caption" color={colors.accentText} style={styles.openQueueText}>
            {t('Open queue')}
          </Text>
          <Icon name="chevron-forward" size={14} color={colors.accentText} />
        </Pressable>
      </View>

      {upNext.length > 0 ? (
        <View style={styles.list}>
          {upNext.map(({ track, queueIndex }) => {
            return (
              <Pressable
                key={`${queueIndex}:${track.key}`}
                onPress={() => handleJump(queueIndex)}
                accessibilityRole="button"
                accessibilityLabel={spokenLabel(t('Play {title} by {artist}', { title: track.title, artist: track.artist }))}
                android_ripple={{ color: colors.ripple }}
                style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}>
                <Artwork
                  uri={track.artworkUri}
                  label={track.album || track.title}
                  size={44}
                  radius={radius.sm}
                  recyclingKey={track.key}
                />
                <View style={styles.meta}>
                  <Text variant="bodyStrong" numberOfLines={1}>
                    {track.title}
                  </Text>
                  <Text variant="caption" numberOfLines={1}>
                    {track.artist}
                  </Text>
                </View>
                <Icon name="play-outline" size={18} color={colors.textTertiary} />
              </Pressable>
            );
          })}
        </View>
      ) : (
        <View style={styles.emptyContainer}>
          <Text variant="caption" color={colors.textSecondary}>
            {t('Nothing up next in queue')}
          </Text>
        </View>
      )}

      <Pressable
        onPress={openQueue}
        accessibilityRole="button"
        accessibilityLabel={t('Open full queue')}
        style={({ pressed }) => [styles.footerButton, pressed && styles.pressed]}>
        <Text variant="bodyStrong" color={colors.text}>
          {t('Open queue')}
        </Text>
        <Icon name="chevron-forward" size={16} color={colors.textSecondary} />
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: space.lg,
    gap: space.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  inWindow: { padding: space.md, gap: space.md },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
  },
  linkPressable: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  openQueueText: {
    fontWeight: '700',
  },
  list: {
    gap: space.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.xs,
    paddingHorizontal: space.xs,
    borderRadius: radius.md,
  },
  rowPressed: {
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  meta: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  emptyContainer: {
    paddingVertical: space.md,
    alignItems: 'center',
  },
  footerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: space.sm,
    paddingHorizontal: space.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  pressed: {
    opacity: 0.7,
  },
}));
