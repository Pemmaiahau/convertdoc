/**
 * Small pure-JS codecs: BMP (decode + encode), ICO (decode container +
 * encode PNG-based favicon packs) and a minimal baseline TIFF reader/writer
 * fallback is handled by utif; this file keeps the dependency-free formats.
 */
import { concat } from './metadata';
import { createRaw, type RawImage } from './raw';

/* ------------------------------------------------------------------ */
/* BMP                                                                */
/* ------------------------------------------------------------------ */

/** Encode as 32-bit BGRA BMP (BITMAPV4HEADER so alpha is honoured). */
export function encodeBmp(img: RawImage, dpi = 96): Uint8Array {
  const { width, height, data } = img;
  const rowBytes = width * 4;
  const pixelBytes = rowBytes * height;
  const headerSize = 14 + 108;
  const out = new Uint8Array(headerSize + pixelBytes);
  const dv = new DataView(out.buffer);
  out[0] = 0x42;
  out[1] = 0x4d;
  dv.setUint32(2, out.length, true);
  dv.setUint32(10, headerSize, true);
  dv.setUint32(14, 108, true); // BITMAPV4HEADER
  dv.setInt32(18, width, true);
  dv.setInt32(22, height, true); // bottom-up
  dv.setUint16(26, 1, true);
  dv.setUint16(28, 32, true);
  dv.setUint32(30, 3, true); // BI_BITFIELDS
  dv.setUint32(34, pixelBytes, true);
  const ppm = Math.round(dpi / 0.0254);
  dv.setInt32(38, ppm, true);
  dv.setInt32(42, ppm, true);
  dv.setUint32(54, 0x00ff0000, true); // R mask
  dv.setUint32(58, 0x0000ff00, true); // G
  dv.setUint32(62, 0x000000ff, true); // B
  dv.setUint32(66, 0xff000000, true); // A
  out.set([0x42, 0x47, 0x52, 0x73], 70); // 'sRGB' (LCS_sRGB written little-endian as "BGRs")
  for (let y = 0; y < height; y++) {
    const srcRow = (height - 1 - y) * rowBytes;
    const dst = headerSize + y * rowBytes;
    for (let x = 0; x < width; x++) {
      const s = srcRow + x * 4;
      const d = dst + x * 4;
      out[d] = data[s + 2]!;
      out[d + 1] = data[s + 1]!;
      out[d + 2] = data[s]!;
      out[d + 3] = data[s + 3]!;
    }
  }
  return out;
}

/**
 * Decode uncompressed BMP (1/4/8-bit palette, 16/24/32-bit, BI_RGB or
 * BI_BITFIELDS). `dibOnly` handles the header-less DIB found inside ICO files.
 */
export function decodeBmp(bytes: Uint8Array, dibOnly = false): RawImage {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let off = 0;
  let pixelOffset: number | undefined;
  if (!dibOnly) {
    if (bytes[0] !== 0x42 || bytes[1] !== 0x4d) throw new Error('Not a BMP file');
    pixelOffset = dv.getUint32(10, true);
    off = 14;
  }
  const dibSize = dv.getUint32(off, true);
  if (dibSize < 40) throw new Error('Unsupported BMP header');
  const width = dv.getInt32(off + 4, true);
  let height = dv.getInt32(off + 8, true);
  const bpp = dv.getUint16(off + 14, true);
  const compression = dv.getUint32(off + 16, true);
  let colorsUsed = dv.getUint32(off + 32, true);
  if (compression !== 0 && compression !== 3) throw new Error('Compressed BMP is not supported');
  const topDown = height < 0;
  height = Math.abs(height);
  if (dibOnly) height = height / 2; // ICO DIB stores XOR + AND masks stacked
  let rMask = 0x00ff0000;
  let gMask = 0x0000ff00;
  let bMask = 0x000000ff;
  let aMask = bpp === 32 ? 0xff000000 : 0;
  let cursor = off + dibSize;
  if (compression === 3) {
    rMask = dv.getUint32(off + 40, true);
    gMask = dv.getUint32(off + 44, true);
    bMask = dv.getUint32(off + 48, true);
    if (dibSize >= 56) aMask = dv.getUint32(off + 52, true);
    if (dibSize === 40) cursor += 12;
  } else if (bpp === 16) {
    rMask = 0x7c00;
    gMask = 0x03e0;
    bMask = 0x001f;
  }
  let palette: Uint8Array | undefined;
  if (bpp <= 8) {
    if (!colorsUsed) colorsUsed = 1 << bpp;
    palette = bytes.subarray(cursor, cursor + colorsUsed * 4);
    cursor += colorsUsed * 4;
  }
  const start = pixelOffset ?? cursor;
  const rowBytes = Math.floor((bpp * width + 31) / 32) * 4;
  const out = createRaw(width, height);
  const d = out.data;
  const shiftOf = (m: number) => (m ? 31 - Math.clz32(m & -m) : 0);
  const bitsOf = (m: number) => (m ? 32 - Math.clz32(m >>> shiftOf(m)) : 0);
  const sr = shiftOf(rMask), sg = shiftOf(gMask), sb = shiftOf(bMask), sa = shiftOf(aMask);
  const br = bitsOf(rMask), bg = bitsOf(gMask), bb = bitsOf(bMask), ba = bitsOf(aMask);
  const expand = (v: number, bits: number) => (bits === 0 ? 0 : bits >= 8 ? v >> (bits - 8) : Math.round((v * 255) / ((1 << bits) - 1)));
  for (let y = 0; y < height; y++) {
    const row = start + (topDown ? y : height - 1 - y) * rowBytes;
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      if (palette) {
        const bitPos = x * bpp;
        const byte = bytes[row + (bitPos >> 3)]!;
        const idx = bpp === 8 ? byte : (byte >> (8 - bpp - (bitPos & 7))) & ((1 << bpp) - 1);
        d[o] = palette[idx * 4 + 2]!;
        d[o + 1] = palette[idx * 4 + 1]!;
        d[o + 2] = palette[idx * 4]!;
        d[o + 3] = 255;
      } else {
        let v: number;
        const p = row + x * (bpp / 8);
        if (bpp === 32) v = dv.getUint32(p, true);
        else if (bpp === 24) v = bytes[p]! | (bytes[p + 1]! << 8) | (bytes[p + 2]! << 16);
        else v = dv.getUint16(p, true);
        d[o] = expand((v & rMask) >>> sr, br);
        d[o + 1] = expand((v & gMask) >>> sg, bg);
        d[o + 2] = expand((v & bMask) >>> sb, bb);
        d[o + 3] = aMask ? expand((v & aMask) >>> sa, ba) : 255;
      }
    }
  }
  // ICO: apply the 1-bit AND mask when there is no alpha channel.
  if (dibOnly && !aMask) {
    const maskRowBytes = Math.floor((width + 31) / 32) * 4;
    const maskStart = start + rowBytes * height;
    for (let y = 0; y < height; y++) {
      const row = maskStart + (height - 1 - y) * maskRowBytes;
      for (let x = 0; x < width; x++) {
        const bit = (bytes[row + (x >> 3)]! >> (7 - (x & 7))) & 1;
        if (bit) d[(y * width + x) * 4 + 3] = 0;
      }
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* ICO                                                                */
/* ------------------------------------------------------------------ */

export interface IcoEntry {
  width: number;
  height: number;
  bytes: Uint8Array;
  isPng: boolean;
}

export function parseIco(bytes: Uint8Array): IcoEntry[] {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint16(0, true) !== 0 || dv.getUint16(2, true) !== 1) throw new Error('Not an ICO file');
  const count = dv.getUint16(4, true);
  const entries: IcoEntry[] = [];
  for (let i = 0; i < count; i++) {
    const e = 6 + i * 16;
    const w = bytes[e]! || 256;
    const h = bytes[e + 1]! || 256;
    const size = dv.getUint32(e + 8, true);
    const offset = dv.getUint32(e + 12, true);
    const data = bytes.subarray(offset, offset + size);
    const isPng = data.length > 8 && data[0] === 0x89 && data[1] === 0x50;
    entries.push({ width: w, height: h, bytes: data, isPng });
  }
  return entries.sort((a, b) => b.width * b.height - a.width * a.height);
}

/** Build an ICO container from PNG-encoded images (each ≤ 256px). */
export function encodeIco(entries: { width: number; height: number; png: Uint8Array }[]): Uint8Array {
  const header = new Uint8Array(6 + entries.length * 16);
  const dv = new DataView(header.buffer);
  dv.setUint16(2, 1, true);
  dv.setUint16(4, entries.length, true);
  let offset = header.length;
  const blobs: Uint8Array[] = [];
  entries.forEach((e, i) => {
    const o = 6 + i * 16;
    header[o] = e.width >= 256 ? 0 : e.width;
    header[o + 1] = e.height >= 256 ? 0 : e.height;
    dv.setUint16(o + 4, 1, true);
    dv.setUint16(o + 6, 32, true);
    dv.setUint32(o + 8, e.png.length, true);
    dv.setUint32(o + 12, offset, true);
    offset += e.png.length;
    blobs.push(e.png);
  });
  return concat([header, ...blobs]);
}

/* ------------------------------------------------------------------ */
/* TIFF (uncompressed RGBA writer, multi-page capable)                 */
/* ------------------------------------------------------------------ */

/** Write a multi-page, uncompressed, 8-bit RGBA little-endian TIFF. */
export function encodeTiff(pages: RawImage[], dpi = 72): Uint8Array {
  const parts: Uint8Array[] = [];
  const header = new Uint8Array(8);
  header.set([0x49, 0x49, 0x2a, 0x00]);
  let offset = 8;
  parts.push(header);
  const ifdOffsets: number[] = [];
  const bodies: { ifd: Uint8Array; pixels: Uint8Array }[] = [];
  pages.forEach((img) => {
    const pixels = new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength);
    const entries: [number, number, number, number | number[]][] = [
      [256, 4, 1, img.width],
      [257, 4, 1, img.height],
      [258, 3, 4, [8, 8, 8, 8]],
      [259, 3, 1, 1],
      [262, 3, 1, 2],
      [273, 4, 1, 0], // strip offset (patched)
      [277, 3, 1, 4],
      [278, 4, 1, img.height],
      [279, 4, 1, pixels.length],
      [282, 5, 1, [dpi, 1]],
      [283, 5, 1, [dpi, 1]],
      [284, 3, 1, 1],
      [296, 3, 1, 2],
      [338, 3, 1, 2], // ExtraSamples: unassociated alpha
    ];
    const ifdSize = 2 + entries.length * 12 + 4;
    // extra data area for values that do not fit in 4 bytes
    const extra: number[] = [];
    const ifd = new Uint8Array(ifdSize + 64);
    const dv = new DataView(ifd.buffer);
    dv.setUint16(0, entries.length, true);
    const ifdStart = offset;
    const pixelStart = ifdStart + ifd.length;
    let extraCursor = ifdSize;
    entries.forEach(([tag, type, count, value], i) => {
      const e = 2 + i * 12;
      dv.setUint16(e, tag, true);
      dv.setUint16(e + 2, type, true);
      dv.setUint32(e + 4, count, true);
      if (tag === 273) dv.setUint32(e + 8, pixelStart, true);
      else if (type === 5) {
        dv.setUint32(e + 8, ifdStart + extraCursor, true);
        const [n, d] = value as number[];
        dv.setUint32(extraCursor, n!, true);
        dv.setUint32(extraCursor + 4, d!, true);
        extraCursor += 8;
      } else if (Array.isArray(value)) {
        dv.setUint32(e + 8, ifdStart + extraCursor, true);
        for (const v of value) {
          dv.setUint16(extraCursor, v, true);
          extraCursor += 2;
        }
      } else if (type === 3) dv.setUint16(e + 8, value, true);
      else dv.setUint32(e + 8, value, true);
    });
    void extra;
    ifdOffsets.push(ifdStart);
    bodies.push({ ifd, pixels });
    offset = pixelStart + pixels.length;
  });
  // link IFDs
  bodies.forEach((b, i) => {
    const next = ifdOffsets[i + 1] ?? 0;
    new DataView(b.ifd.buffer).setUint32(2 + 14 * 12, next, true);
    parts.push(b.ifd, b.pixels);
  });
  new DataView(header.buffer).setUint32(4, ifdOffsets[0] ?? 8, true);
  return concat(parts);
}
