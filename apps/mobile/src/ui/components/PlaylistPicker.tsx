import { View } from 'react-native';

import { addToPlaylist, createPlaylist, usePlaylists, type AppTrack } from '@/core';

import { errorMessage } from '../actions';
import { haptics } from '../haptics';
import { closeSheet, showSheet, showToast } from '../overlay';
import { makeStyles, space, useColors } from '../theme';
import { SheetAction, SheetHeader, SheetScrollView } from './ActionSheet';
import { Icon } from './Icon';
import { ListRow } from './ListRow';
import { PlaylistArtwork } from './PlaylistArtwork';
import { PromptSheet } from './PromptSheet';
import { Text } from './Text';
import { plural } from '@/ui/format';
import { t, tn } from '@/i18n';

/** Sheet content: choose (or create) a playlist to add `tracks` to. `onAdded` runs once they are in (a selection closes itself then). */
export function PlaylistPicker({ tracks, onAdded }: { tracks: AppTrack[]; onAdded?: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  const playlists = usePlaylists();
  const what = tracks.length === 1 ? tracks[0].title : plural(tracks.length, 'song');
  return (
    <View>
      <SheetHeader title={t('Add to playlist')} subtitle={what} />
      <SheetAction
        icon="add-circle-outline"
        label={t('New playlist')}
        keepOpen
        onPress={() =>
          showSheet(
            <PromptSheet
              title={t('New playlist')}
              placeholder={t('Playlist name')}
              submitLabel={t("Create")}
              onSubmit={(name) => void createAndAdd(name, tracks, onAdded)}
            />,
          )
        }
      />
      {playlists.length > 0 ? (
        <SheetScrollView style={styles.list} contentContainerStyle={styles.listContent}>
          {playlists.map((p) => (
            <ListRow
              key={p.id}
              leading={<PlaylistArtwork uris={p.artworkUris} name={p.name} size={44} />}
              title={p.name}
              subtitle={plural(p.trackCount, 'song')}
              onPress={() => {
                haptics.select();
                closeSheet();
                void addAndSay(p.id, p.name, tracks, onAdded);
              }}
            />
          ))}
        </SheetScrollView>
      ) : (
        <View style={styles.empty}>
          <Icon name="list" size={18} color={colors.textTertiary} />
          <Text variant="caption">{t('No playlists yet — create your first one.')}</Text>
        </View>
      )}
    </View>
  );
}

/** Adds the songs and says where they went; false when it failed (the error is shown). */
async function addAndSay(playlistId: string, name: string, tracks: AppTrack[], onAdded?: () => void): Promise<boolean> {
  try {
    await addToPlaylist(playlistId, tracks);
  } catch (e) {
    haptics.warn();
    showToast(errorMessage(e), 'error');
    return false;
  }
  onAdded?.();
  showToast(tracks.length === 1 ? t('Added to {name}', { name }) : tn('Added {count} song to {name}', 'Added {count} songs to {name}', tracks.length, { name }), 'success');
  return true;
}

async function createAndAdd(name: string, tracks: AppTrack[], onAdded?: () => void) {
  let id: string;
  try {
    id = await createPlaylist(name);
  } catch (e) {
    haptics.warn();
    showToast(errorMessage(e), 'error');
    return;
  }
  await addAndSay(id, name, tracks, onAdded);
}

const useStyles = makeStyles(() => ({
  list: { maxHeight: 380 },
  listContent: { paddingBottom: space.sm },
  empty: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.xl, paddingVertical: space.lg },
}));
