import { trueHdAtmos, type AudioBytes } from "./dolby-bitstream";

// Matroska EBML, RFC 8794 and RFC 9559. IDs retain the VINT width marker, sizes and track numbers do not.
function vint(bytes: Uint8Array, start: number, keepMarker = false) {
  const first = bytes[start] ?? 0;
  if (!first) return null;
  const length = Math.clz32(first) - 23;
  if (start + length > bytes.length || (keepMarker && length > 4)) return null;
  const valueBits = 8 - length;
  let value = keepMarker ? first : first & ((1 << valueBits) - 1);
  let unknown = !keepMarker && value === (1 << valueBits) - 1;
  for (let i = 1; i < length; i++) {
    value = value * 256 + bytes[start + i]!;
    unknown &&= bytes[start + i] === 255;
  }
  return Number.isSafeInteger(value) || unknown ? { length, value, unknown } : null;
}

async function* elements(reader: AudioBytes, start: number, end: number) {
  for (let at = start, count = 0; at < end && count < 4096; count++) {
    const bytes = await reader.read(at, Math.min(12, end - at));
    const id = vint(bytes, 0, true);
    const size = id && vint(bytes, id.length);
    if (!id || !size) break;
    const payload = at + id.length + size.length;
    const next = size.unknown ? end : payload + size.value;
    if (next > end) break;
    yield { id: id.value, start: payload, end: next };
    at = next;
  }
}

async function firstTrueHdTrack(reader: AudioBytes, start: number, end: number): Promise<number | null> {
  for await (const entry of elements(reader, start, end)) {
    if (entry.id !== 0xae) continue; // TrackEntry
    let type: number | undefined;
    let number: number | undefined;
    let codec: string | undefined;
    for await (const field of elements(reader, entry.start, entry.end)) {
      const size = field.end - field.start;
      if ((field.id === 0x83 || field.id === 0xd7) && size > 0 && size <= 6) {
        const value = (await reader.read(field.start, size)).reduce((n, byte) => n * 256 + byte, 0);
        if (field.id === 0x83) type = value;
        else number = value;
      } else if (field.id === 0x86 && size === 8) {
        codec = String.fromCharCode(...await reader.read(field.start, size));
      }
    }
    if (type === 2) return codec === "A_TRUEHD" ? number ?? null : null;
  }
  return null;
}

async function* blocks(reader: AudioBytes, start: number, end: number) {
  for await (const element of elements(reader, start, end)) {
    if (element.id === 0xa3) yield element; // SimpleBlock
    if (element.id === 0xa0) {
      for await (const field of elements(reader, element.start, element.end)) {
        if (field.id === 0xa1) yield field; // Block in BlockGroup
      }
    }
  }
}

/** Reads early blocks of the same first audio track the stream converter selects. */
export async function trueHdInMatroska(reader: AudioBytes): Promise<boolean> {
  for await (const element of elements(reader, 0, reader.size)) {
    if (element.id !== 0x18538067) continue; // Segment
    let track: number | null = null;
    let checked = 0;
    for await (const part of elements(reader, element.start, element.end)) {
      if (part.id === 0x1654ae6b) { // Tracks
        track = await firstTrueHdTrack(reader, part.start, part.end);
        if (track === null) return false;
      }
      if (track === null || part.id !== 0x1f43b675) continue; // Cluster
      for await (const block of blocks(reader, part.start, part.end)) {
        const header = await reader.read(block.start, Math.min(8, block.end - block.start));
        const number = vint(header, 0);
        if (number?.value !== track) continue;
        const audio = block.start + number.length + 3; // timecode, flags, optional lacing header, then units
        if (audio < block.end && trueHdAtmos(await reader.read(audio, Math.min(64 * 1024, block.end - audio)))) return true;
        if (++checked >= 256) return false;
      }
    }
    return false;
  }
  return false;
}
