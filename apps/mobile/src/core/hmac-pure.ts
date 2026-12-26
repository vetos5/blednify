/** HMAC-SHA256 over an async SHA-256 (expo-crypto has no HMAC of its own). */
export async function hmacSha256Hex(sha256: (data: Uint8Array<ArrayBuffer>) => Promise<ArrayBuffer>, key: Uint8Array, message: string): Promise<string> {
  const block = new Uint8Array(64);
  block.set(key.length > 64 ? new Uint8Array(await sha256(new Uint8Array(key))) : key);
  const pad = (byte: number, data: Uint8Array): Uint8Array<ArrayBuffer> => {
    const out = new Uint8Array(64 + data.length);
    for (let i = 0; i < 64; i++) out[i] = block[i]! ^ byte;
    out.set(data, 64);
    return out;
  };
  const inner = new Uint8Array(await sha256(pad(0x36, new TextEncoder().encode(message))));
  const mac = new Uint8Array(await sha256(pad(0x5c, inner)));
  return Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('');
}

export const hexBytes = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], (b) => parseInt(b, 16));
