/** "Customize album": the Poster style's own image, logo, accent and title face for one album. Kept on this device. */
import { useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  pickAlbumImage,
  setAlbumLook,
  TITLE_FONTS,
  useAlbumLook,
  useCoverColors,
  useLookImage,
} from '@/core';

import { haptics } from '../haptics';
import { showSheet, showToast } from '../overlay';
import { makeStyles, space, useColors } from '../theme';
import { hasFilePicker } from '@/ui/tv/tv';
import { TITLE_FONT_NAMES } from '../title-font';
import { SheetAction, SheetHeader, SheetScrollView, useSheetListHeight } from './ActionSheet';
import { Chip } from './Chip';
import { Icon } from './Icon';
import { PressableScale } from './PressableScale';
import { Text } from './Text';

type AlbumRef = { key: string; title: string; artworkUri: string | null };

/** The entry in the album page's menu. */
export function CustomizeAlbumAction({ album }: { album: AlbumRef }) {
  return <SheetAction icon="color-palette-outline" label="Customize album" keepOpen onPress={() => showSheet(<Customize album={album} />)} />;
}

function Customize({ album }: { album: AlbumRef }) {
  const styles = useStyles();
  const colors = useColors();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const listHeight = useSheetListHeight(height * 0.86 - 112 - insets.bottom);
  const look = useAlbumLook(album.key);
  const poster = useLookImage(look?.poster);
  const cover = useCoverColors(poster ?? album.artworkUri);
  const swatches = cover ? [...new Set([...cover.accents, cover.main])].slice(0, 5) : [];

  const pick = (field: 'poster' | 'logo') => {
    pickAlbumImage(album.key, field)
      .then((r) => {
        if (r === 'not-an-image') showToast(field === 'logo' ? 'A logo has to be a PNG' : 'That file is not a PNG, JPEG or WebP image');
        else if (r === 'too-large') showToast('That image is over 15 MB');
      })
      .catch(() => showToast("Couldn't save that image"));
  };
  const accent = (value: string | undefined) => {
    haptics.select();
    setAlbumLook(album.key, { accent: value });
  };

  return (
    <View>
      <SheetHeader title="Customize album" subtitle={album.title} artworkUri={poster ?? album.artworkUri} artworkLabel={album.title} />
      <SheetScrollView style={{ maxHeight: listHeight }}>
        {hasFilePicker ? <SheetAction icon="image-outline" label={look?.poster ? 'Change poster image' : 'Choose poster image'} keepOpen onPress={() => pick('poster')} /> : null}
        {look?.poster ? (
          <SheetAction icon="close-circle-outline" label="Remove poster image" keepOpen onPress={() => setAlbumLook(album.key, { poster: undefined })} />
        ) : null}
        {hasFilePicker ? <SheetAction icon="pencil-outline" label={look?.logo ? 'Change logo (PNG)' : 'Choose logo (transparent PNG)'} keepOpen onPress={() => pick('logo')} /> : null}
        {look?.logo ? (
          <SheetAction icon="close-circle-outline" label="Remove logo" keepOpen onPress={() => setAlbumLook(album.key, { logo: undefined })} />
        ) : null}

        <View style={styles.group}>
          <Text variant="micro">ACCENT</Text>
          <View style={styles.row}>
            <Chip label="Auto" selected={!look?.accent} onPress={() => accent(undefined)} />
            <Chip label="None" selected={look?.accent === 'none'} onPress={() => accent('none')} />
            {swatches.map((c, i) => (
              <PressableScale
                key={c}
                accessibilityRole="radio"
                accessibilityState={{ selected: look?.accent === c }}
                accessibilityLabel={`Cover color ${i + 1}`}
                onPress={() => accent(c)}
                style={[styles.ring, look?.accent === c && { borderColor: colors.text }]}>
                <View style={[styles.swatch, { backgroundColor: c }]}>
                  {look?.accent === c ? <Icon name="checkmark" size={14} color={colors.white} /> : null}
                </View>
              </PressableScale>
            ))}
          </View>
        </View>

        <View style={styles.group}>
          <Text variant="micro">TITLE FONT</Text>
          <View style={styles.row}>
            <Chip label="Default" selected={!look?.font} onPress={() => setAlbumLook(album.key, { font: undefined })} />
            {TITLE_FONTS.map((f) => (
              <Chip key={f} label={TITLE_FONT_NAMES[f]} selected={look?.font === f} onPress={() => setAlbumLook(album.key, { font: f })} />
            ))}
          </View>
        </View>

        <View style={styles.group}>
          <Text variant="caption">Shown in the Poster style, on this device only. A logo takes the title&apos;s place on the album page.</Text>
        </View>
        {look ? <SheetAction icon="refresh-outline" label="Reset album look" keepOpen onPress={() => setAlbumLook(album.key, null)} /> : null}
      </SheetScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  group: { paddingHorizontal: space.xl, paddingVertical: space.md, gap: space.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  ring: { padding: 2, borderRadius: 20, borderWidth: 2, borderColor: 'transparent' },
  swatch: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.borderStrong },
}));
