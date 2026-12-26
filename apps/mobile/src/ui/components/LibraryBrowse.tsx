import { FlashList } from '@shopify/flash-list';
import { useMemo, type ReactNode } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAllRemoteTracks, useLocalTracks } from '@/core';
import { combineBrowseTracks } from '@/core/library-browse-pure';
import { ChromeHost, useChromeInset } from '@/ui/chrome';
import { plural } from '@/ui/format';
import { makeStyles, radius, space, useColors } from '@/ui/theme';
import { Backdrop } from './Backdrop';
import { Icon, type IconName } from './Icon';
import { EmptyState } from './EmptyState';
import { ListRow } from './ListRow';
import { Loading } from './Loading';
import { DockedMiniPlayer } from './MiniPlayer';
import { ScreenHeader } from './ScreenHeader';

export function useBrowseCatalog() {
  const { tracks: remote, isLoading } = useAllRemoteTracks();
  const local = useLocalTracks();
  const tracks = useMemo(() => combineBrowseTracks(local, remote), [local, remote]);
  return { tracks, isLoading };
}

export function BrowseScreen({ title, children }: { title: string; children: ReactNode }) {
  const styles = useStyles();
  return (
    <ChromeHost overlay={<DockedMiniPlayer />}>
      <View style={styles.root}>
        <Backdrop />
        <ScreenHeader title={title} />
        {children}
      </View>
    </ChromeHost>
  );
}

/** What a list on these screens pads at the bottom: the safe area and whatever the mini player covers. */
export function useBrowseInset(): number {
  return useSafeAreaInsets().bottom + useChromeInset('detail');
}

export function BrowseGroups({ rows, loading, open }: {
  rows: { name: string; count: number; unit?: string }[];
  loading: boolean;
  open: (name: string) => void;
}) {
  const bottom = useBrowseInset();
  return (
    <FlashList
      data={rows}
      keyExtractor={(row) => row.name}
      contentContainerStyle={{ paddingBottom: bottom + space.xl }}
      ListEmptyComponent={loading ? <Loading /> : <EmptyState icon="musical-notes-outline" title="Nothing to show" />}
      renderItem={({ item }) => (
        <ListRow title={item.name} subtitle={plural(item.count, item.unit ?? 'song')} chevron onPress={() => open(item.name)} />
      )}
    />
  );
}

export function BrowseIcon({ icon }: { icon: IconName }) {
  const styles = useStyles();
  const colors = useColors();
  return <View style={styles.icon}><Icon name={icon} size={20} color={colors.accentText} /></View>;
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.bg },
  icon: { width: 40, height: 40, borderRadius: radius.sm, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' },
}));
