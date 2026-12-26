import { useGlobalSearchParams, usePathname } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { connectionLabel, useConnection, useLikedTracks, usePlaylists, useServerKind, useServerPlaylists, type Playlist, type ServerPlaylist } from '@/core';

import { Artwork } from '../components/Artwork';
import { BrandMark } from '../components/BrandMark';
import { Icon, type IconName } from '../components/Icon';
import { openPlaylistActions, openServerPlaylistActions, promptNewPlaylist } from '../components/PlaylistActions';
import { PlaylistArtwork } from '../components/PlaylistArtwork';
import { Text } from '../components/Text';
import { nav, type LibraryFilter } from '../nav';
import { SIDEBAR_RAIL_WIDTH, SIDEBAR_WIDTH } from '../layout';
import { makeStyles, radius, space, useColors } from '../theme';
import { requestSearchFocus } from './store';
import { Tip } from './Tip';
import { Pressable } from './web';
import { plural } from '@/ui/format';
import { t } from '@/i18n';

/** Left navigation of the wide layout. `rail` collapses it to icons on narrower windows. */
export function Sidebar({ rail }: { rail: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  const path = usePathname();
  const { filter } = useGlobalSearchParams<{ filter?: string }>();
  const playlists = usePlaylists();
  const serverPlaylists = useServerPlaylists();
  const liked = useLikedTracks();
  const libraryFilter = path === '/library' ? (filter ?? 'playlists') : null;

  return (
    <View style={[styles.root, { width: rail ? SIDEBAR_RAIL_WIDTH : SIDEBAR_WIDTH }]} accessibilityRole="navigation">
      <View style={[styles.brand, rail && styles.brandRail]}>
        <BrandMark size={28} />
        {rail ? null : (
          <Text variant="subheading" style={styles.wordmark}>
            Blednify
          </Text>
        )}
      </View>

      <View style={styles.group}>
        <NavItem rail={rail} icon="home-outline" iconActive="home" label={t('Home')} active={path === '/'} onPress={() => nav.tab('index')} />
        <NavItem
          rail={rail}
          icon="search-outline"
          iconActive="search"
          label={t('Search')}
          hint={t('Ctrl K')}
          active={path === '/search'}
          onPress={() => {
            nav.tab('search');
            requestSearchFocus();
          }}
        />
        <NavItem
          rail={rail}
          icon="albums-outline"
          iconActive="albums"
          label={t('Library')}
          active={libraryFilter === 'playlists'}
          onPress={() => nav.library('playlists')}
        />
      </View>

      <View style={styles.divider} />

      <ScrollView style={styles.flex} contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <LibraryItem
          rail={rail}
          label={t('Liked songs')}
          sub={`${liked.length} ${liked.length === 1 ? 'song' : 'songs'}`}
          art={<Artwork uri={null} label={t('Liked')} size={rail ? 40 : 36} radius={radius.sm} fallbackIcon="heart" />}
          active={libraryFilter === 'liked'}
          onPress={() => nav.library('liked')}
        />
        <LibraryItem
          rail={rail}
          label={t('Albums')}
          art={<TileIcon icon="disc-outline" rail={rail} />}
          active={libraryFilter === 'albums'}
          onPress={() => nav.library('albums' satisfies LibraryFilter)}
        />
        <LibraryItem
          rail={rail}
          label={t('Recently played')}
          art={<TileIcon icon="time-outline" rail={rail} />}
          active={libraryFilter === 'recents'}
          onPress={() => nav.library('recents')}
        />

        <View style={[styles.sectionRow, rail && styles.sectionRowRail]}>
          {rail ? null : (
            <Text variant="micro" color={colors.textTertiary} style={styles.flex}>
              {t('PLAYLISTS')}
            </Text>
          )}
          <Tip label={t('New playlist')} side={rail ? 'right' : 'top'}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('New playlist')}
              onPress={promptNewPlaylist}
              style={({ hovered }) => [styles.addBtn, hovered && styles.hover]}>
              <Icon name="add" size={18} color={colors.textSecondary} />
            </Pressable>
          </Tip>
        </View>
        {playlists.map((p) => (
          <PlaylistItem key={p.id} playlist={p} rail={rail} active={path === `/playlist/${p.id}`} />
        ))}
        {playlists.length === 0 && !rail ? (
          <Text variant="caption" color={colors.textTertiary} style={styles.emptyNote}>
            {t('Right-click any song and choose “Add to playlist”.')}
          </Text>
        ) : null}
        {serverPlaylists.length ? (
          <View style={[styles.sectionRow, rail && styles.sectionRowRail]}>
            {rail ? null : (
              <Text variant="micro" color={colors.textTertiary} style={styles.flex}>
                {t('ON YOUR SERVER')}
              </Text>
            )}
          </View>
        ) : null}
        {serverPlaylists.map((p) => (
          <ServerPlaylistItem key={p.id} playlist={p} rail={rail} active={path === `/server-playlist/${p.id}`} />
        ))}
      </ScrollView>

      <View style={styles.divider} />
      <Footer rail={rail} active={path === '/settings' || path.startsWith('/settings/') || path === '/appearance'} />
    </View>
  );
}

function NavItem({
  rail,
  icon,
  iconActive,
  label,
  hint,
  active,
  onPress,
}: {
  rail: boolean;
  icon: IconName;
  iconActive: IconName;
  label: string;
  hint?: string;
  active: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  const colors = useColors();
  const row = (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ hovered }) => [styles.nav, rail && styles.navRail, hovered && styles.hover, active && styles.active]}>
      {({ hovered }) => (
        <>
          <Icon
            name={active ? iconActive : icon}
            size={22}
            strokeWidth={active ? 2.5 : 2}
            color={active || hovered ? colors.text : colors.textSecondary}
          />
          {rail ? null : (
            <Text variant="bodyStrong" color={active || hovered ? colors.text : colors.textSecondary} style={styles.flex}>
              {label}
            </Text>
          )}
          {!rail && hint && hovered ? (
            <Text variant="mono" style={styles.hint}>
              {hint}
            </Text>
          ) : null}
        </>
      )}
    </Pressable>
  );
  return rail ? (
    <Tip label={label} shortcut={hint} side="right">
      {row}
    </Tip>
  ) : (
    row
  );
}

function TileIcon({ icon, rail }: { icon: IconName; rail: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  const size = rail ? 40 : 36;
  return (
    <View style={[styles.tileIcon, { width: size, height: size }]}>
      <Icon name={icon} size={18} color={colors.textSecondary} />
    </View>
  );
}

function LibraryItem({
  rail,
  label,
  sub,
  art,
  active,
  onPress,
  onContextMenu,
}: {
  rail: boolean;
  label: string;
  sub?: string;
  art: ReactNode;
  active: boolean;
  onPress: () => void;
  onContextMenu?: (e: MouseEvent) => void;
}) {
  const styles = useStyles();
  const colors = useColors();
  const row = (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={sub && !rail ? undefined : label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      {...(onContextMenu ? ({ onContextMenu } as object) : null)}
      style={({ hovered }) => [styles.item, rail && styles.itemRail, hovered && styles.hover, active && styles.active]}>
      {art}
      {rail ? null : (
        <View style={styles.itemText}>
          <Text variant="body" color={active ? colors.accentText : colors.text} numberOfLines={1} style={styles.itemTitle}>
            {label}
          </Text>
          {sub ? (
            <Text variant="caption" numberOfLines={1} style={styles.itemSub}>
              {sub}
            </Text>
          ) : null}
        </View>
      )}
    </Pressable>
  );
  return rail ? (
    <Tip label={label} side="right">
      {row}
    </Tip>
  ) : (
    row
  );
}

function PlaylistItem({ playlist: p, rail, active }: { playlist: Playlist; rail: boolean; active: boolean }) {
  return (
    <LibraryItem
      rail={rail}
      label={p.name}
      sub={plural(p.trackCount, 'song')}
      art={<PlaylistArtwork uris={p.artworkUris} name={p.name} size={rail ? 40 : 36} />}
      active={active}
      onPress={() => nav.playlist(p.id)}
      onContextMenu={(e) => {
        e.preventDefault();
        openPlaylistActions(p, { anchor: { x: e.clientX, y: e.clientY } });
      }}
    />
  );
}

function ServerPlaylistItem({ playlist: p, rail, active }: { playlist: ServerPlaylist; rail: boolean; active: boolean }) {
  return (
    <LibraryItem
      rail={rail}
      label={p.name}
      sub={plural(p.trackCount, 'song')}
      art={<PlaylistArtwork uris={p.artworkUris} name={p.name} size={rail ? 40 : 36} />}
      active={active}
      onPress={() => nav.serverPlaylist(p.id)}
      onContextMenu={(e) => {
        e.preventDefault();
        openServerPlaylistActions(p, { anchor: { x: e.clientX, y: e.clientY } });
      }}
    />
  );
}

function Footer({ rail, active }: { rail: boolean; active: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  const conn = useConnection();
  const login = useServerKind() !== 'blednify';
  const status = connectionLabel(conn.state, conn.trackCount, { short: true, login });
  const dot = conn.state === 'online' ? colors.success : conn.state === 'connecting' || conn.state === 'phone-offline' ? colors.textTertiary : colors.danger;
  const row = (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={rail ? t('Settings. Server: {status}', { status }) : undefined}
      onPress={nav.settings}
      style={({ hovered }) => [styles.nav, rail && styles.navRail, hovered && styles.hover, active && styles.active]}>
      {({ hovered }) => (
        <>
          <View>
            <Icon name="settings-outline" size={20} color={active || hovered ? colors.text : colors.textSecondary} />
            <View style={[styles.statusDot, { backgroundColor: dot, borderColor: colors.bg }]} />
          </View>
          {rail ? null : (
            <View style={styles.flex}>
              <Text variant="bodyStrong" color={active || hovered ? colors.text : colors.textSecondary}>
                {t('Settings')}
              </Text>
              <Text variant="caption" numberOfLines={1} style={styles.itemSub}>
                {status}
              </Text>
            </View>
          )}
        </>
      )}
    </Pressable>
  );
  return <View style={styles.footer}>{rail ? <Tip label={t('Settings · {status}', { status })} side="right">{row}</Tip> : row}</View>;
}

const useStyles = makeStyles((colors) => ({
  root: {
    backgroundColor: colors.surface,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: colors.border,
    paddingTop: space.lg,
    zIndex: 2,
  },
  flex: { flex: 1 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 2, paddingHorizontal: space.lg + 2, marginBottom: space.lg },
  brandRail: { paddingHorizontal: 0, justifyContent: 'center' },
  wordmark: { letterSpacing: -0.4 },
  group: { paddingHorizontal: space.sm, gap: 2 },
  nav: {
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.md,
    borderRadius: radius.sm,
  },
  navRail: { justifyContent: 'center', paddingHorizontal: 0 },
  hover: { backgroundColor: colors.pressed },
  active: { backgroundColor: colors.surface3 },
  hint: { fontSize: 10, color: colors.textTertiary },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginHorizontal: space.md, marginVertical: space.md },
  scroll: { paddingHorizontal: space.sm, paddingBottom: space.md, gap: 2 },
  sectionRow: { flexDirection: 'row', alignItems: 'center', paddingLeft: space.md, marginTop: space.md, marginBottom: space.xs },
  sectionRowRail: { justifyContent: 'center', paddingLeft: 0 },
  addBtn: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  item: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.xs + 2, borderRadius: radius.sm },
  itemRail: { justifyContent: 'center' },
  itemText: { flex: 1, minWidth: 0 },
  itemTitle: { fontSize: 14, lineHeight: 18, fontWeight: '600' },
  itemSub: { fontSize: 12, lineHeight: 16 },
  tileIcon: { borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface2 },
  emptyNote: { paddingHorizontal: space.md, paddingTop: space.xs },
  footer: { paddingHorizontal: space.sm, paddingBottom: space.md },
  statusDot: { position: 'absolute', right: -3, bottom: -2, width: 9, height: 9, borderRadius: 5, borderWidth: 2 },
}));
