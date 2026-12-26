import { useEffect, useState } from 'react';
import { Platform, type ImageSourcePropType } from 'react-native';

import { useImageSource } from '@/core';

import type { CardArt } from './ShareCard';

const NONE: CardArt = { cover: null, blurred: null, blurRadius: 0 };

/**
 * The cover for a card. On phones it is the server's (or the file's) picture, blurred by the image view. On the web
 * the capture draws neither CSS filters nor pictures from elsewhere reliably, so both are made here as data URIs.
 * Null while they are being made.
 */
export function useCardArt(uri: string | null | undefined): CardArt | null {
  const source = useImageSource(uri, 512);
  const [made, setMade] = useState<{ uri: string; art: CardArt } | null>(null);
  const web = Platform.OS === 'web';
  const url = source?.uri;

  useEffect(() => {
    if (!web || !url) return;
    let live = true;
    void draw(url, source?.headers)
      .catch(() => NONE)
      .then((art) => live && setMade({ uri: url, art }));
    return () => {
      live = false;
    };
  }, [web, url, source]);

  if (!uri || !url) return NONE;
  if (!web) return { cover: source as ImageSourcePropType, blurred: source as ImageSourcePropType, blurRadius: 24 };
  return made?.uri === url ? made.art : null;
}

async function draw(url: string, headers: Record<string, string> | undefined): Promise<CardArt> {
  const res = await fetch(url, { headers });
  if (!res.ok) return NONE;
  const bitmap = await createImageBitmap(await res.blob());
  const square = (size: number, from: CanvasImageSource, side: { w: number; h: number }, blur = 0): HTMLCanvasElement => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    if (blur) ctx.filter = `blur(${blur}px)`;
    const s = Math.min(side.w, side.h);
    // A blurred picture is drawn past its edges, or they would fade out.
    ctx.drawImage(from, (side.w - s) / 2, (side.h - s) / 2, s, s, -blur * 2, -blur * 2, size + blur * 4, size + blur * 4);
    return canvas;
  };
  const cover = square(384, bitmap, { w: bitmap.width, h: bitmap.height });
  // Down to a handful of pixels first: a soft picture even where canvas filters don't exist (Safari).
  const tiny = square(24, bitmap, { w: bitmap.width, h: bitmap.height });
  const blurred = square(256, tiny, { w: 24, h: 24 }, 12);
  bitmap.close();
  return { cover: { uri: cover.toDataURL('image/jpeg', 0.92) }, blurred: { uri: blurred.toDataURL('image/jpeg', 0.9) }, blurRadius: 0 };
}
