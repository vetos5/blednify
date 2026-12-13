import { Image } from 'expo-image';
import { useState } from 'react';
import { Platform, View } from 'react-native';

import { makeStyles, radius as radii } from '../theme';
import { Artwork } from './Artwork';
import { coverCachePolicy } from './image-policy';
import { NATIVE_SIZED_COVERS, useImageSource } from '@/core';

/** A cover that fills its cell has no size to ask the server for until it is laid out (see Artwork). */
const MEASURED = Platform.OS === 'web' || NATIVE_SIZED_COVERS;

function Cell({ uri, size }: { uri: string; size?: number }) {
  const styles = useStyles();
  // The sized copy failed to load (offline, covers cached before sizing): try the original once (native).
  const [originalUri, setOriginalUri] = useState<string | null>(null);
  const source = useImageSource(MEASURED && !size ? null : uri, size === undefined || originalUri === uri ? undefined : size / 2);
  return (
    <Image
      source={source}
      style={styles.cell}
      contentFit="cover"
      cachePolicy={coverCachePolicy(size)}
      recyclingKey={uri}
      transition={120}
      onError={() => {
        if (Platform.OS !== 'web' && source && source.uri !== uri) setOriginalUri(uri);
      }}
      accessibilityLabel=""
    />
  );
}

/** 2×2 mosaic when a playlist has 4 covers, single cover otherwise, branded fallback when empty. */
export function PlaylistArtwork({ uris, name, size, radius = radii.sm }: { uris: string[]; name: string; size?: number; radius?: number }) {
  const styles = useStyles();
  const [measuredWidth, setMeasuredWidth] = useState<number>();
  if (uris.length < 4) {
    return <Artwork uri={uris[0]} label={name} size={size} radius={radius} fallbackIcon="musical-notes" />;
  }
  const box = size !== undefined ? { width: size, height: size } : styles.fill;
  return (
    <View
      style={[styles.grid, box, { borderRadius: radius }]}
      onLayout={MEASURED && size === undefined ? (e) => setMeasuredWidth(Math.ceil(e.nativeEvent.layout.width)) : undefined}>
      {uris.slice(0, 4).map((uri, i) => (
        <Cell key={i} uri={uri} size={size ?? measuredWidth} />
      ))}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  grid: { flexDirection: 'row', flexWrap: 'wrap', overflow: 'hidden', backgroundColor: colors.surface2 },
  fill: { width: '100%', aspectRatio: 1 },
  cell: { width: '50%', height: '50%' },
}));
