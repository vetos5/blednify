/** A tiny RGBA thumbnail of a cover, for its colors. Web: the browser decodes, a canvas scales it down. */
import { sizedArtworkUrl } from './cover-size';

export type Sample = { data: ArrayLike<number>; width: number; height: number };

const SIDE = 40;

export function sampleCover(uri: string): Promise<Sample> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    // Same-origin covers still send the session cookie; another server's must allow CORS, or the canvas can't be read.
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = SIDE;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('no canvas');
        ctx.drawImage(img, 0, 0, SIDE, SIDE);
        resolve({ data: ctx.getImageData(0, 0, SIDE, SIDE).data, width: SIDE, height: SIDE });
      } catch (e) {
        reject(e);
      }
    };
    img.onerror = () => reject(new Error('cover not loaded'));
    img.src = sizedArtworkUrl(uri, 64);
  });
}
