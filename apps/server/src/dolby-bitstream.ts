// Dependency-free so the local import reader can use the same bitstream checks.
export interface AudioBytes {
  readonly size: number;
  read(offset: number, length: number): Promise<Uint8Array>;
}

class Bits {
  constructor(private readonly bytes: Uint8Array, private offset: number, private readonly end: number) {}

  skip(n: number): void {
    if (n > this.end - this.offset) throw new RangeError("truncated bitstream");
    this.offset += n;
  }

  get(n: number): number {
    const start = this.offset;
    this.skip(n);
    let value = 0;
    for (let i = start; i < this.offset; i++) value = value * 2 + ((this.bytes[i >>> 3]! >>> (7 - i % 8)) & 1);
    return value;
  }

  variable(n: number): number {
    let value = 0;
    for (let group = 0; group < 4; group++) {
      value += this.get(n);
      if (!this.get(1)) return value;
      value = (value + 1) * 2 ** n;
    }
    throw new RangeError("oversized variable field");
  }
}

const word = (b: Uint8Array, i: number) => b[i]! * 256 + b[i + 1]!;
const uint = (b: Uint8Array, i: number) => word(b, i) * 65536 + word(b, i + 2);
const channelCount = [2, 1, 2, 3, 3, 4, 4, 5] as const;

export type Eac3Info = { channels: number; immersive: 'atmos' | null };

export function dec3Info(data: Uint8Array): Eac3Info | null {
  // EC3SpecificBox, ETSI TS 102 366 Annex F and FFmpeg movenc.c (mov_write_eac3_tag).
  let at = 2;
  let channels = 0;
  const count = (data[1]! & 7) + 1;
  for (let i = 0; i < count; i++) {
    if (at + 3 > data.length) return null;
    const config = data[at + 1]!;
    const dependent = (data[at + 2]! >> 1) & 15;
    if (i === 0) {
      channels = channelCount[(config >> 1) & 7]! + (config & 1);
      if (dependent && at + 4 <= data.length) {
        const locations = ((data[at + 2]! & 1) << 8) | data[at + 3]!;
        // chan_loc bits 0 through 8, with paired channel locations counted twice.
        const widths = [2, 2, 1, 1, 2, 2, 2, 1, 1];
        channels += widths.reduce((n, width, bit) => n + ((locations >> bit) & 1) * width, 0);
      }
    }
    at += dependent ? 4 : 3;
  }
  if (at > data.length) return null;
  return { channels, immersive: at + 2 <= data.length && (data[at]! & 1) !== 0 && data[at + 1]! > 0 ? 'atmos' : null };
}

function* boxes(bytes: Uint8Array, start: number, end: number) {
  for (let at = start; at + 8 <= end;) {
    const header = uint(bytes, at) === 1 ? 16 : 8;
    if (at + header > end) return;
    const size = header === 16 ? uint(bytes, at + 8) * 2 ** 32 + uint(bytes, at + 12) : uint(bytes, at) || end - at;
    if (size < header || size > end - at) return;
    yield { type: uint(bytes, at + 4), start: at + header, end: at + size };
    at += size;
  }
}

export function eac3InMoov(bytes: Uint8Array): Eac3Info | null {
  const child = (type: number, start: number, end: number) => {
    for (const box of boxes(bytes, start, end)) if (box.type === type) return box;
    return null;
  };
  for (const trak of boxes(bytes, 0, bytes.length)) {
    if (trak.type !== 0x7472616b) continue;
    const mdia = child(0x6d646961, trak.start, trak.end);
    if (!mdia) continue;
    const handler = child(0x68646c72, mdia.start, mdia.end);
    if (!handler || handler.end - handler.start < 12 || uint(bytes, handler.start + 8) !== 0x736f756e) continue;
    const minf = child(0x6d696e66, mdia.start, mdia.end);
    const stbl = minf && child(0x7374626c, minf.start, minf.end);
    const stsd = stbl && child(0x73747364, stbl.start, stbl.end);
    if (!stsd) return null;
    for (const entry of boxes(bytes, stsd.start + 8, stsd.end)) {
      if (entry.type !== 0x65632d33 || entry.end - entry.start < 28) return null; // ec-3
      const version = word(bytes, entry.start + 8);
      const extension = [0, 16, 36][version];
      if (extension === undefined) return null;
      const config = child(0x64656333, entry.start + 28 + extension, entry.end);
      return config ? dec3Info(bytes.subarray(config.start, config.end)) : null;
    }
    return null;
  }
  return null;
}

export async function eac3InMp4(reader: AudioBytes): Promise<Eac3Info | null> {
  for (let at = 0; at + 8 <= reader.size;) {
    const bytes = await reader.read(at, 16);
    if (bytes.length < 8) break;
    const header = uint(bytes, 0) === 1 ? 16 : 8;
    if (bytes.length < header) break;
    const size = header === 16 ? uint(bytes, 8) * 2 ** 32 + uint(bytes, 12) : uint(bytes, 0) || reader.size - at;
    if (size < header || size > reader.size - at) break;
    if (uint(bytes, 4) === 0x6d6f6f76) {
      return size <= 24 * 1024 * 1024 ? eac3InMoov(await reader.read(at + header, size - header)) : null;
    }
    at += size;
  }
  return null;
}

// ETSI TS 102 366 E.1.2.2, plus EMDF container/JOC payload IDs from MediaInfo File_Ac3.cpp.
function hasJoc(frame: Uint8Array): boolean {
  for (let at = 40; at + 32 + 17 <= frame.length * 8; at++) {
    const byte = at >>> 3;
    if (((uint(frame, byte) >>> (16 - at % 8)) & 0xffff) !== 0x5838) continue;
    const start = at + 32;
    const length = new Bits(frame, at + 16, start).get(16) * 8;
    const end = start + length;
    if (end + 17 > frame.length * 8) continue;
    try {
      const bits = new Bits(frame, start, end);
      if (bits.get(2) !== 0) continue;
      if (bits.get(3) === 7) bits.variable(3);
      let joc = false;
      for (let id = bits.get(5); id; id = bits.get(5)) {
        if (id === 31) id += bits.variable(5);
        const sampleOffset = bits.get(1);
        if (sampleOffset) bits.skip(12);
        if (bits.get(1)) bits.variable(11);
        if (bits.get(1)) bits.variable(2);
        if (bits.get(1)) bits.skip(8); // codecdatae
        if (!bits.get(1)) {
          const aligned = !sampleOffset && bits.get(1);
          if (aligned) bits.skip(2);
          if (sampleOffset || aligned) bits.skip(7);
        }
        const payloadBytes = bits.variable(8);
        bits.skip(payloadBytes * 8);
        joc ||= id === 14 && payloadBytes > 0;
      }
      const protection = [0, 8, 32, 128];
      const primary = bits.get(2);
      bits.skip(protection[primary]! + protection[bits.get(2)]!);
      if (primary && joc) return true;
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }
  return false;
}

export function rawEac3(bytes: Uint8Array, size = bytes.length): (Eac3Info & { duration: number; sampleRate: number; bitrate: number }) | null {
  let first: { channels: number; sampleRate: number } | undefined;
  let immersive: 'atmos' | null = null;
  let seconds = 0;
  let at = 0;
  for (; at + 6 <= bytes.length;) {
    const flags = bytes[at + 4]!;
    const bsid = bytes[at + 5]! >> 3;
    const frameType = bytes[at + 2]! >> 6;
    if (word(bytes, at) !== 0x0b77 || bsid < 11 || bsid > 16 || frameType === 3) break;
    const length = ((word(bytes, at + 2) & 2047) + 1) * 2;
    if (length < 8 || at + length > bytes.length) break;
    const rateCode = flags >> 6;
    const blockCode = (flags >> 4) & 3;
    const rate = rateCode === 3 ? [24000, 22050, 16000][blockCode] : [48000, 44100, 32000][rateCode];
    if (!rate) break;
    const primary = frameType !== 1 && ((bytes[at + 2]! >> 3) & 7) === 0;
    if (primary) {
      first ??= { channels: channelCount[(flags >> 1) & 7]! + (flags & 1), sampleRate: rate };
      seconds += (rateCode === 3 ? 6 : [1, 2, 3, 6][blockCode]!) * 256 / rate;
    }
    if (first && !immersive && hasJoc(bytes.subarray(at, at + length))) immersive = 'atmos';
    at += length;
  }
  return first && seconds ? { ...first, immersive, duration: seconds * size / at, bitrate: at * 8 / seconds } : null;
}

export function trueHdAtmos(bytes: Uint8Array): boolean {
  // FFmpeg mlp_parse.c / mlpdec.c: four substreams and the high bit of substream_info.
  for (let i = 0; i + 28 <= bytes.length; i++) {
    if (bytes[i] !== 0xf8 || uint(bytes, i) !== 0xf8726fba || word(bytes, i + 8) !== 0xb752) continue;
    const size = 28 + ((bytes[i + 25]! & 1) ? 2 + (bytes[i + 26]! >> 4) * 2 : 0);
    if (i + size > bytes.length || bytes[i + 16]! >> 4 !== 4 || !(bytes[i + 17]! & 0x80)) continue;
    // FFmpeg mlp.c uses a big-endian CRC-16 (polynomial 0x002d) and two little-endian words.
    let crc = 0;
    for (let j = i; j < i + size - 4; j++) {
      crc ^= bytes[j]! << 8;
      for (let bit = 0; bit < 8; bit++) crc = ((crc << 1) ^ (crc & 0x8000 ? 0x002d : 0)) & 0xffff;
    }
    if ((crc ^ word(bytes, i + size - 4)) === word(bytes, i + size - 2)) return true;
  }
  return false;
}

/** AC-4 sync frame timing from ETSI TS 103 190-1 §4.2.3.1 and FFmpeg ac4_parser.c. */
export function rawAc4(bytes: Uint8Array, size = bytes.length): { duration: number; sampleRate: number; bitrate: number } | null {
  const samplesTimesFive = [10010, 10000, 9600, 8008, 8000, 5005, 5000, 4800, 4004, 4000, 2400, 2002, 2000, 10240];
  let sampleRate = 0;
  let seconds = 0;
  let frames = 0;
  let at = 0;
  try {
    while (at + 7 <= bytes.length) {
      const sync = word(bytes, at);
      if (sync !== 0xac40 && sync !== 0xac41) break;
      const shortSize = word(bytes, at + 2);
      const header = shortSize === 0xffff ? 7 : 4;
      const payload = header === 7 ? bytes[at + 4]! * 65536 + word(bytes, at + 5) : shortSize;
      const end = at + header + payload;
      const next = end + (sync === 0xac41 ? 2 : 0);
      if (payload < 3 || next > bytes.length) break;
      const bits = new Bits(bytes, (at + header) * 8, end * 8);
      if (bits.get(2) === 3) bits.variable(2); // bitstream_version
      bits.skip(10); // sequence_counter
      if (bits.get(1) && bits.get(3)) bits.skip(2); // wait_frames and br_code
      const rate = bits.get(1) ? 48000 : 44100;
      const index = bits.get(4);
      const samples = samplesTimesFive[index];
      if (!samples || (rate === 44100 && index !== 13) || (sampleRate && sampleRate !== rate)) break;
      sampleRate = rate;
      seconds += samples / (5 * rate);
      at = next;
      frames++;
    }
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
  }
  return frames >= 2 ? { duration: seconds * size / at, sampleRate, bitrate: at * 8 / seconds } : null;
}
