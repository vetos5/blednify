import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const CAST_TTL_SECONDS = 4 * 60 * 60;

export function castSigner(now = Date.now) {
  const key = randomBytes(32);
  const sign = (id: string, expires: number) =>
    createHmac("sha256", key).update(JSON.stringify([id, expires])).digest();
  return {
    issue(id: string) {
      const expires = Math.floor(now() / 1000) + CAST_TTL_SECONDS;
      return { expires, sig: sign(id, expires).toString("hex") };
    },
    accepts(id: string, expires: string, sig: string) {
      const timestamp = Number(expires);
      return /^\d+$/.test(expires) && Number.isSafeInteger(timestamp) &&
        timestamp > Math.floor(now() / 1000) && /^[0-9a-f]{64}$/.test(sig) &&
        timingSafeEqual(sign(id, timestamp), Buffer.from(sig, "hex"));
    },
  };
}

/** Conservative set shared by Default Media Receivers, including older hardware. */
export function castContentType(mime: string, codec: string | null, channels?: number | null, sampleRate?: number | null, bitDepth?: number | null): string | null {
  if ((channels ?? 0) > 2) return null;
  if (mime === "audio/flac") return (sampleRate ?? 0) <= 96_000 && (bitDepth ?? 0) <= 24 ? mime : null;
  if (mime === "audio/mpeg" || mime === "audio/wav") return mime;
  if (mime === "audio/ogg" && codec && /opus|vorbis/i.test(codec)) return mime;
  // The tag reader calls it "MPEG-4/AAC".
  if (mime === "audio/mp4" && codec && /(?:^|\/)aac(?:[ -]|$)/i.test(codec)) return mime;
  return null;
}
