import { FlashList } from '@shopify/flash-list';
import { useMemo, type ReactNode } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAllRemoteTracks, useLocalTracks } from '@/core';
import { plural } from '@/ui/format';
import { makeStyles, space } from '@/ui/theme';
import { Backdrop } from './Backdrop';
import { EmptyState } from './EmptyState';
import { ListRow } from './ListRow';
import { Loading } from './Loading';
import { ScreenHeader } from './ScreenHeader';

export function useBrowseCatalog() {
  const { tracks: remote, isLoading } = useAllRemoteTracks();
  const local = useLocalTracks();
  const tracks = useMemo(() => [...local.filter((t) => t.origin === 'local'), ...remote], [local, remote]);
  return { tracks, isLoading };
}

export function BrowseScreen({ title, children }: { title: string; children: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.root}>
      <Backdrop />
      <ScreenHeader title={title} />
      {children}
    </View>
  );
}

export function BrowseGroups({ rows, loading, open }: {
  rows: { name: string; count: number; unit?: string }[];
  loading: boolean;
  open: (name: string) => void;
}) {
  const { bottom } = useSafeAreaInsets();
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

const useStyles = makeStyles((colors) => ({ root: { flex: 1, backgroundColor: colors.bg } }));
