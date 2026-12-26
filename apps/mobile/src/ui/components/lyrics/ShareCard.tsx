import { LinearGradient } from 'expo-linear-gradient';
import { Image, PixelRatio, Platform, StyleSheet, View, type ImageSourcePropType } from 'react-native';

import { appIconById, useAppIcon } from '@/core';
import { cardFontSize } from '@/core/lyrics-pure';
import { Text } from '@/ui/components/Text';
import { gradientFor } from '@/ui/theme';

export type CardLook = 'gradient' | 'blurred' | 'paper';
export type CardShape = 'story' | 'square';
export type CardArt = { cover: ImageSourcePropType | null; blurred: ImageSourcePropType | null; blurRadius: number };

/** The picture is 1080 pixels wide whatever the screen: the copy that gets captured is laid out at this width. */
export const CAPTURE_WIDTH = 1080 / PixelRatio.get();
export const cardHeight = (width: number, shape: CardShape) => (shape === 'story' ? (width * 16) / 9 : width);

/** Ink on the plain paper look: a picture, so it does not follow the app's theme. */
const PAPER = '#F3EEE3';
const INK = '#1F1B16';

/** The card itself. Every measure is in 360ths of its width, so the preview and the captured copy are the same picture. */
export function ShareCard({
  width,
  look,
  shape,
  title,
  artist,
  seed,
  art,
  lines,
  onArtLoaded,
}: {
  width: number;
  look: CardLook;
  shape: CardShape;
  title: string;
  artist: string;
  /** What the gradient's colours come from (the album). */
  seed: string;
  art: CardArt;
  lines: readonly string[];
  onArtLoaded?: () => void;
}) {
  const icon = appIconById(useAppIcon());
  const u = width / 360;
  const height = cardHeight(width, shape);
  const story = shape === 'story';
  const [from, to] = gradientFor(seed);
  const paper = look === 'paper';
  const ink = paper ? INK : '#fff';
  const quiet = paper ? 'rgba(31,27,22,0.62)' : 'rgba(255,255,255,0.74)';
  const pad = (story ? 30 : 24) * u;
  const coverSize = (story ? 64 : 48) * u;
  // What is left for the words: the card less its padding, the cover's row, the mark and the gaps.
  const room = height - pad * 2 - coverSize - (story ? 96 : 44) * u;
  const fontSize = cardFontSize(lines, width - pad * 2, room, (story ? 32 : 27) * u);

  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 * u }}>
      <View
        style={{
          width: coverSize,
          height: coverSize,
          borderRadius: (paper ? 2 : 8) * u,
          overflow: 'hidden',
          backgroundColor: to,
          alignItems: 'center',
          justifyContent: 'center',
        }}>
        {art.cover ? (
          <Image source={art.cover} style={{ width: coverSize, height: coverSize }} resizeMode="cover" onLoad={onArtLoaded} onError={onArtLoaded} fadeDuration={0} />
        ) : (
          <Text allowFontScaling={false} style={{ color: '#fff', fontSize: 24 * u, lineHeight: 30 * u }}>
            ♪
          </Text>
        )}
      </View>
      <View style={{ flex: 1 }}>
        <Text allowFontScaling={false} numberOfLines={1} style={[styles.text, { color: ink, fontSize: 15 * u, lineHeight: 21 * u, fontWeight: '800' }]}>
          {title}
        </Text>
        <Text allowFontScaling={false} numberOfLines={1} style={[styles.text, { color: quiet, fontSize: 13 * u, lineHeight: 19 * u, fontWeight: '600' }]}>
          {artist}
        </Text>
      </View>
    </View>
  );

  return (
    <View collapsable={false} style={{ width, height, overflow: 'hidden', backgroundColor: paper ? PAPER : to }}>
      {look === 'gradient' ? (
        <>
          <LinearGradient colors={[from, to]} start={{ x: 0, y: 0 }} end={{ x: 0.6, y: 1 }} style={StyleSheet.absoluteFill} />
          <LinearGradient colors={['rgba(0,0,0,0.04)', 'rgba(0,0,0,0.42)']} style={StyleSheet.absoluteFill} />
        </>
      ) : null}
      {look === 'blurred' ? (
        <>
          {art.blurred ? (
            // Square and as tall as the card, centred: no cropping rule for the capture to get wrong.
            <Image
              source={art.blurred}
              blurRadius={art.blurRadius}
              style={{ position: 'absolute', width: height * 1.1, height: height * 1.1, left: (width - height * 1.1) / 2, top: -height * 0.05 }}
              fadeDuration={0}
            />
          ) : (
            <LinearGradient colors={[from, to]} style={StyleSheet.absoluteFill} />
          )}
          <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.48)' }]} />
        </>
      ) : null}
      <View style={{ flex: 1, padding: pad }}>
        {header}
        {paper ? <View style={{ height: 1.5 * u, backgroundColor: INK, marginTop: 16 * u, opacity: 0.8 }} /> : null}
        <View style={{ flex: 1, justifyContent: 'center', gap: fontSize * 0.4, overflow: 'hidden' }}>
          {lines.map((line, i) => (
            <Text key={i} allowFontScaling={false} style={[styles.text, { color: ink, fontSize, lineHeight: fontSize * 1.25, fontWeight: '800' }]}>
              {line}
            </Text>
          ))}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 6 * u }}>
          <Image source={icon.image as ImageSourcePropType} style={{ width: 18 * u, height: 18 * u, borderRadius: 5 * u }} fadeDuration={0} />
          <Text allowFontScaling={false} style={[styles.text, { color: quiet, fontSize: 12 * u, lineHeight: 18 * u, fontWeight: '700' }]}>
            Blednify
          </Text>
        </View>
      </View>
    </View>
  );
}

// html2canvas draws spaced letters one at a time and loses the kerning.
const styles = StyleSheet.create({ text: { letterSpacing: Platform.OS === 'web' ? 0 : -0.2 } });
