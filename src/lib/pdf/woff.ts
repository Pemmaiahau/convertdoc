/**
 * Unwrap a WOFF 1 file into the TrueType/OpenType font inside it. PDF viewers
 * cannot read WOFF, so the plain font is what gets embedded.
 */
import { unzlibSync } from 'fflate';

export function toSfnt(input: ArrayBuffer): Uint8Array {
  const data = new Uint8Array(input);
  const view = new DataView(input);
  if (data.length < 44 || view.getUint32(0) !== 0x774f4646 /* wOFF */) return data;

  const count = view.getUint16(12);
  const tables = Array.from({ length: count }, (_, i) => {
    const at = 44 + i * 20;
    const offset = view.getUint32(at + 4);
    const compressed = view.getUint32(at + 8);
    const length = view.getUint32(at + 12);
    const raw = data.subarray(offset, offset + compressed);
    return { tag: view.getUint32(at), checksum: view.getUint32(at + 16), bytes: compressed < length ? unzlibSync(raw) : raw };
  });

  const padded = (n: number) => (n + 3) & ~3;
  const header = 12 + count * 16;
  const out = new Uint8Array(header + tables.reduce((sum, t) => sum + padded(t.bytes.length), 0));
  const write = new DataView(out.buffer);
  const power = Math.floor(Math.log2(count));
  write.setUint32(0, view.getUint32(4));
  write.setUint16(4, count);
  write.setUint16(6, 2 ** power * 16);
  write.setUint16(8, power);
  write.setUint16(10, count * 16 - 2 ** power * 16);

  let offset = header;
  tables.forEach((t, i) => {
    const at = 12 + i * 16;
    write.setUint32(at, t.tag);
    write.setUint32(at + 4, t.checksum);
    write.setUint32(at + 8, offset);
    write.setUint32(at + 12, t.bytes.length);
    out.set(t.bytes, offset);
    offset += padded(t.bytes.length);
  });
  return out;
}
