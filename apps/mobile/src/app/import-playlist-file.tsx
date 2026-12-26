import { FlashList } from '@shopify/flash-list';
import { getDocumentAsync } from 'expo-document-picker';
import { File } from 'expo-file-system';
import { useState } from 'react';
import { Platform, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { createPlaylist, useAllRemoteTracks, useLocalTracks, useServerBase, useSettings, type AppTrack } from '@/core';
import { matchPlaylist, parsePlaylist, type PlaylistEntry } from '@/core/import/playlist-pure';
import { combineBrowseTracks } from '@/core/library-browse-pure';
import { fetchLocalSourcePaths, fetchServerFolders } from '@/core/library-folders';
import { extOf } from '@/core/util';
import { errorMessage } from '@/ui/actions';
import { EmptyState } from '@/ui/components/EmptyState';
import { BrowseScreen } from '@/ui/components/LibraryBrowse';
import { ListRow } from '@/ui/components/ListRow';
import { Loading } from '@/ui/components/Loading';
import { PrimaryButton } from '@/ui/components/PrimaryButton';
import { Text } from '@/ui/components/Text';
import { plural } from '@/ui/format';
import { nav } from '@/ui/nav';
import { showToast } from '@/ui/overlay';
import { makeStyles, space } from '@/ui/theme';
import { t } from '@/i18n';

type Review = { name: string; tracks: AppTrack[]; missing: PlaylistEntry[] };

export default function ImportPlaylistFileScreen() {
  const styles = useStyles();
  const { bottom } = useSafeAreaInsets();
  const { tracks: remote, isLoading } = useAllRemoteTracks();
  const local = useLocalTracks();
  const base = useServerBase();
  const { serverKind } = useSettings();
  const [review, setReview] = useState<Review | null>(null);
  const [working, setWorking] = useState(false);
  const [saving, setSaving] = useState(false);

  async function pick() {
    setWorking(true);
    try {
      const result = await getDocumentAsync({ type: '*/*', base64: false, copyToCacheDirectory: true });
      if (result.canceled) return;
      const asset = result.assets[0];
      const name = asset.name;
      const ext = extOf(name);
      if (!['m3u', 'm3u8', 'pls', 'xspf'].includes(ext)) throw new Error(t('Choose an M3U, M3U8, PLS or XSPF file.'));
      const file = Platform.OS === 'web' ? asset.file : new File(asset.uri);
      if (!file) throw new Error(t('This browser did not provide the selected file.'));
      let entries: PlaylistEntry[];
      try {
        if (file.size > 5 * 1024 * 1024) throw new Error(t('Choose a playlist under 5 MB.'));
        entries = parsePlaylist(await file.text(), ext);
      } finally {
        if (file instanceof File) file.delete();
      }
      if (!entries.length) throw new Error(t('No songs were found in this playlist file.'));
      const [devicePaths, serverPaths] = await Promise.all([
        fetchLocalSourcePaths(),
        serverKind === 'blednify' && base ? fetchServerFolders(base, '', true).catch(() => []) : [],
      ]);
      const localIndex = new Map(devicePaths.map(({ id, source_path }) => [id, source_path]));
      const serverIndex = new Map(serverPaths.flatMap((entry) => entry.kind === 'track' ? [[entry.track.id, entry.path]] : []));
      const catalog = combineBrowseTracks(local, remote).map((track) => ({
        track, path: track.origin === 'local' ? localIndex.get(track.id) : serverIndex.get(track.id),
      }));
      setReview({ name: name.slice(0, -(ext.length + 1)), ...matchPlaylist(entries, catalog) });
    } catch (error) {
      showToast(errorMessage(error), 'error');
    } finally {
      setWorking(false);
    }
  }

  async function save() {
    if (!review || saving) return;
    setSaving(true);
    try {
      const id = await createPlaylist(review.name, review.tracks);
      showToast(t('Playlist imported'), 'success');
      nav.playlist(id);
    } catch (error) {
      showToast(errorMessage(error), 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <BrowseScreen title={t('Import playlist file')}>
      {review ? (
        <FlashList
          data={review.missing}
          keyExtractor={(_, index) => String(index)}
          contentContainerStyle={{ paddingBottom: bottom + space.xl }}
          ListHeaderComponent={
            <View style={styles.summary}>
              <Text variant="heading">{review.name}</Text>
              <Text variant="body">{t('{matched} matched · {missing} not found', { matched: plural(review.tracks.length, 'song'), missing: review.missing.length })}</Text>
              {review.tracks.length ? <PrimaryButton label={t('Save playlist')} icon="add" disabled={saving} onPress={() => void save()} /> : null}
              <PrimaryButton label={t('Choose another file')} variant="surface" disabled={working || saving} onPress={() => void pick()} />
              {review.missing.length ? <Text variant="subheading">{t('Songs not found')}</Text> : null}
            </View>
          }
          renderItem={({ item }) => (
            <ListRow title={item.title || item.path?.split(/[\\/]/).at(-1) || t('Unknown song')} subtitle={item.artist} />
          )}
        />
      ) : working || isLoading ? <Loading /> : (
        <EmptyState icon="playlist-import" title={t('Import from a file')} message={t('Choose an M3U, M3U8, PLS or XSPF file to match songs in your library.')}>
          <PrimaryButton label={t('Choose file')} onPress={() => void pick()} />
        </EmptyState>
      )}
    </BrowseScreen>
  );
}

const useStyles = makeStyles(() => ({
  summary: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.sm },
}));
