import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { gradientFor, makeStyles, radius as radii } from '../theme';
import { Icon, type IconName } from './Icon';
import { coverCachePolicy, ROW_THUMB_MAX_SIZE } from './image-policy';
import { Text } from './Text';
import { NATIVE_SIZED_COVERS, coverUriForWidth, sizedArtworkUrl, useImageSource, useLite } from '@/core';

/** A blurred cover needs little source detail, even behind a full-screen surface. */
const BACKDROP_PX = 64;
/**
 * On a phone the backdrop is blurred too, but the blur there is kept soft (60-90), so it gets a larger source than the
 * web's 64 px: a 256 px server cover. Without it a Codetta / Navidrome page blurred the whole 1000+ px original, which
 * is what the Android emulator's software GPU crashed on (an unsized 1000 px original).
 */
const NATIVE_BACKDROP_PX = 256;

export type ArtworkProps = {
  uri: string | null | undefined;
  /** Text used for the fallback tile initials and gradient seed (album / artist / track title). */
  label: string;
  size?: number;
  radius?: number;
  round?: boolean;
  /** Use an icon instead of initials in the fallback tile. */
  fallbackIcon?: IconName;
  /** Show the fallback behind the image until the caller clears this callback on first display. */
  onCoverReady?: () => void;
  recyclingKey?: string;
  priority?: 'low' | 'normal' | 'high';
  style?: StyleProp<ViewStyle>;
};

function initials(label: string) {
  const words = label
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return '♪';
  return (words[0][0] + (words[1]?.[0] ?? '')).toUpperCase();
}

/** Cover art via expo-image (memory+disk cache, see image-policy.ts) with a branded gradient fallback. */
export function Artwork({ uri, label, size, radius = radii.sm, round, fallbackIcon, onCoverReady, recyclingKey, priority, style }: ArtworkProps) {
  const styles = useStyles();
  const lite = useLite();
  const [failedUri, setFailedUri] = useState<string | null>(null);
  // The sized copy of this cover failed to load (offline, covers cached before sizing): try the original once.
  const [originalUri, setOriginalUri] = useState<string | null>(null);
  const [measuredWidth, setMeasuredWidth] = useState<number>();
  // A cover that fills its cell (a grid) has no size to ask the server for until it is laid out.
  const measure = size === undefined && (Platform.OS === 'web' || NATIVE_SIZED_COVERS);
  // Grid cells can be wider on desktop. Wait for their actual width instead of decoding an original
  // or requesting a phone-sized thumbnail first.
  const slot = originalUri === uri ? undefined : (size ?? measuredWidth);
  const source = useImageSource(measure && !measuredWidth ? null : uri, slot);
  const showImage = !!uri && uri !== failedUri;
  const borderRadius = round ? 9999 : radius;
  const box = size !== undefined ? { width: size, height: size } : styles.fill;

  return (
    <View
      style={[styles.base, box, { borderRadius }, style]}
      onLayout={measure ? (e) => setMeasuredWidth(Math.ceil(e.nativeEvent.layout.width)) : undefined}>
      {!showImage || onCoverReady ? <Fallback label={label} icon={fallbackIcon} size={size} /> : null}
      {showImage ? (
        <Image
          source={source}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          cachePolicy={coverCachePolicy(size)}
          recyclingKey={recyclingKey ?? uri}
          // A recycled row can change covers several times during one fling. Avoid redrawing
          // the Android blur target for 120 ms after every thumbnail loads.
          transition={lite || (Platform.OS === 'android' && size !== undefined && size <= ROW_THUMB_MAX_SIZE) ? 0 : 120}
          priority={priority}
          onDisplay={onCoverReady}
          onError={() => {
            // Native only: the web keeps one request per cover.
            if (Platform.OS !== 'web' && uri && source && source.uri !== uri && originalUri !== uri) setOriginalUri(uri);
            else setFailedUri(uri);
          }}
          // Decorative: the row or card around it carries the name. (expo-image web ignores `alt` on the loaded image.)
          accessibilityLabel=""
          accessibilityIgnoresInvertColors
        />
      ) : null}
    </View>
  );
}

/**
 * Full-bleed cover behind a screen. Keep the original blur/tint, using a small source on web to reduce
 * decoded image memory. Stretching an unblurred 16px cover visibly changes high-contrast artwork.
 */
export function ArtworkBackdrop({ uri, blurRadius, transition }: { uri: string | null | undefined; blurRadius: number; transition: number }) {
  const web = Platform.OS === 'web';
  const lite = useLite();
  const backdropUri = !uri ? uri : web ? sizedArtworkUrl(uri, BACKDROP_PX) : coverUriForWidth(uri, NATIVE_BACKDROP_PX, { web: false, ratio: 1 });
  const source = useImageSource(lite ? null : backdropUri);
  if (!source) return null;
  return (
    <Image
      source={source}
      style={StyleSheet.absoluteFill}
      contentFit="cover"
      blurRadius={blurRadius}
      cachePolicy="memory-disk"
      transition={transition}
      accessibilityLabel=""
    />
  );
}

function Fallback({ label, icon, size }: { label: string; icon?: IconName; size?: number }) {
  const styles = useStyles();
  const [from, to] = gradientFor(label);
  const glyph = size !== undefined ? Math.max(12, Math.round(size * 0.34)) : 40;
  return (
    <LinearGradient colors={[from, to]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.fallback}>
      {icon ? (
        <Icon name={icon} size={glyph} color="rgba(255,255,255,0.92)" />
      ) : (
        <Text style={[styles.initials, { fontSize: glyph, lineHeight: glyph * 1.15 }]}>{initials(label)}</Text>
      )}
    </LinearGradient>
  );
}

const useStyles = makeStyles((colors) => ({
  base: { overflow: 'hidden', backgroundColor: colors.surface2 },
  fill: { width: '100%', aspectRatio: 1 },
  fallback: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  initials: { color: 'rgba(255,255,255,0.92)', fontWeight: '800', letterSpacing: -0.5 },
}));
