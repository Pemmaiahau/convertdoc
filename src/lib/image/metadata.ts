/**
 * Container-level metadata helpers that work on encoded bytes (no decoding):
 *  - JPEG: segment walking, DPI in JFIF APP0, strip/copy EXIF, orientation
 *  - PNG : chunk walking, pHYs (DPI), strip ancillary metadata chunks
 *  - WebP: RIFF chunk walking, strip EXIF/XMP
 */
import { dpiToPixelsPerMetre, pixelsPerMetreToDpi } from '../units';

/* ------------------------------------------------------------------ */
/* JPEG                                                               */
/* ------------------------------------------------------------------ */

export interface JpegSegment {
  marker: number;
  /** Offset of the 0xFF marker byte. */
  start: number;
  /** Offset just past the segment (next marker). */
  end: number;
}

/** Walk JPEG marker segments up to (and including) SOS. */
export function jpegSegments(bytes: Uint8Array): JpegSegment[] {
  const out: JpegSegment[] = [];
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return out;
  let i = 2;
  while (i + 4 <= bytes.length) {
    if (bytes[i] !== 0xff) break;
    const marker = bytes[i + 1]!;
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      out.push({ marker, start: i, end: i + 2 });
      i += 2;
      continue;
    }
    const len = (bytes[i + 2]! << 8) | bytes[i + 3]!;
    const end = i + 2 + len;
    out.push({ marker, start: i, end });
    if (marker === 0xda) break; // SOS: entropy-coded data follows
    i = end;
  }
  return out;
}

const META_MARKERS = new Set([0xe1, 0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xeb, 0xec, 0xed, 0xee, 0xef, 0xfe]);

/** Remove EXIF, XMP, ICC(APP2), IPTC(APP13), comments... losslessly. JFIF APP0 is kept. */
export function stripJpegMetadata(bytes: Uint8Array, opts: { keepIcc?: boolean } = {}): Uint8Array {
  const segs = jpegSegments(bytes);
  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  let cursor = 2;
  for (const s of segs) {
    if (s.marker === 0xd8) continue;
    const isIcc = s.marker === 0xe2 && ascii(bytes, s.start + 4, 11) === 'ICC_PROFILE';
    const drop = META_MARKERS.has(s.marker) && !(opts.keepIcc && isIcc);
    if (!drop) parts.push(bytes.subarray(s.start, s.end));
    cursor = s.end;
    if (s.marker === 0xda) break;
  }
  parts.push(bytes.subarray(cursor));
  return concat(parts);
}

/** Extract the raw EXIF APP1 segment payload (after "Exif\0\0"), or null. */
export function getJpegExif(bytes: Uint8Array): Uint8Array | null {
  for (const s of jpegSegments(bytes)) {
    if (s.marker === 0xe1 && ascii(bytes, s.start + 4, 4) === 'Exif') return bytes.subarray(s.start + 10, s.end);
    if (s.marker === 0xda) break;
  }
  return null;
}

/** Set the EXIF Orientation tag inside a TIFF-structured EXIF payload to `value` (in place, if present). */
export function setExifOrientation(exif: Uint8Array, value: number): boolean {
  if (exif.length < 8) return false;
  const little = exif[0] === 0x49 && exif[1] === 0x49;
  const dv = new DataView(exif.buffer, exif.byteOffset, exif.byteLength);
  const ifd0 = dv.getUint32(4, little);
  if (ifd0 + 2 > exif.length) return false;
  const count = dv.getUint16(ifd0, little);
  for (let i = 0; i < count; i++) {
    const e = ifd0 + 2 + i * 12;
    if (e + 12 > exif.length) return false;
    if (dv.getUint16(e, little) === 0x0112) {
      dv.setUint16(e + 8, value, little);
      return true;
    }
  }
  return false;
}

/** Insert an EXIF APP1 segment right after SOI (and after JFIF APP0 if present). */
export function insertJpegExif(bytes: Uint8Array, exifPayload: Uint8Array): Uint8Array {
  const header = new Uint8Array(10);
  const len = exifPayload.length + 8;
  header.set([0xff, 0xe1, (len >> 8) & 0xff, len & 0xff, 0x45, 0x78, 0x69, 0x66, 0, 0]);
  const segs = jpegSegments(bytes);
  let insertAt = 2;
  const app0 = segs.find((s) => s.marker === 0xe0);
  if (app0) insertAt = app0.end;
  return concat([bytes.subarray(0, insertAt), header, exifPayload, bytes.subarray(insertAt)]);
}

/** Read the DPI stored in the JFIF APP0 segment (units: 1 = dpi, 2 = dpcm). */
export function getJpegDpi(bytes: Uint8Array): number | undefined {
  const app0 = jpegSegments(bytes).find((s) => s.marker === 0xe0 && ascii(bytes, s.start + 4, 4) === 'JFIF');
  if (!app0) return undefined;
  const units = bytes[app0.start + 11];
  const x = (bytes[app0.start + 12]! << 8) | bytes[app0.start + 13]!;
  if (units === 1) return x;
  if (units === 2) return Math.round(x * 2.54);
  return undefined;
}

/** Write DPI into the JFIF APP0 segment, creating one if missing. */
export function setJpegDpi(bytes: Uint8Array, dpi: number): Uint8Array {
  const d = Math.max(1, Math.min(65535, Math.round(dpi)));
  const segs = jpegSegments(bytes);
  const app0 = segs.find((s) => s.marker === 0xe0 && ascii(bytes, s.start + 4, 4) === 'JFIF');
  if (app0) {
    const out = new Uint8Array(bytes);
    out[app0.start + 11] = 1;
    out[app0.start + 12] = (d >> 8) & 0xff;
    out[app0.start + 13] = d & 0xff;
    out[app0.start + 14] = (d >> 8) & 0xff;
    out[app0.start + 15] = d & 0xff;
    return out;
  }
  const seg = new Uint8Array([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, (d >> 8) & 0xff, d & 0xff, (d >> 8) & 0xff, d & 0xff, 0, 0]);
  return concat([bytes.subarray(0, 2), seg, bytes.subarray(2)]);
}

/* ------------------------------------------------------------------ */
/* PNG                                                                */
/* ------------------------------------------------------------------ */

export interface PngChunk {
  type: string;
  start: number;
  end: number;
  dataStart: number;
  length: number;
}

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function pngChunks(bytes: Uint8Array): PngChunk[] {
  const out: PngChunk[] = [];
  if (bytes.length < 8 || !PNG_SIG.every((b, i) => bytes[i] === b)) return out;
  let i = 8;
  while (i + 12 <= bytes.length) {
    const length = ((bytes[i]! << 24) | (bytes[i + 1]! << 16) | (bytes[i + 2]! << 8) | bytes[i + 3]!) >>> 0;
    const type = ascii(bytes, i + 4, 4);
    const end = i + 12 + length;
    out.push({ type, start: i, end, dataStart: i + 8, length });
    if (type === 'IEND' || end > bytes.length) break;
    i = end;
  }
  return out;
}

const PNG_META_CHUNKS = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME', 'pHYs']);

export function stripPngMetadata(bytes: Uint8Array, opts: { keepPhys?: boolean } = {}): Uint8Array {
  const chunks = pngChunks(bytes);
  if (!chunks.length) return bytes;
  const parts: Uint8Array[] = [bytes.subarray(0, 8)];
  for (const c of chunks) {
    if (PNG_META_CHUNKS.has(c.type) && !(opts.keepPhys && c.type === 'pHYs')) continue;
    parts.push(bytes.subarray(c.start, c.end));
  }
  return concat(parts);
}

export function getPngDpi(bytes: Uint8Array): number | undefined {
  const phys = pngChunks(bytes).find((c) => c.type === 'pHYs');
  if (!phys || phys.length < 9) return undefined;
  const dv = new DataView(bytes.buffer, bytes.byteOffset + phys.dataStart, 9);
  if (dv.getUint8(8) !== 1) return undefined;
  return pixelsPerMetreToDpi(dv.getUint32(0));
}

/** Insert or replace a pHYs chunk carrying `dpi` (placed right after IHDR). */
export function setPngDpi(bytes: Uint8Array, dpi: number): Uint8Array {
  const chunks = pngChunks(bytes);
  const ihdr = chunks.find((c) => c.type === 'IHDR');
  if (!ihdr) return bytes;
  const ppm = dpiToPixelsPerMetre(dpi);
  const data = new Uint8Array(9);
  const dv = new DataView(data.buffer);
  dv.setUint32(0, ppm);
  dv.setUint32(4, ppm);
  dv.setUint8(8, 1);
  const chunk = makePngChunk('pHYs', data);
  const parts: Uint8Array[] = [bytes.subarray(0, 8)];
  for (const c of chunks) {
    if (c.type === 'pHYs') continue;
    parts.push(bytes.subarray(c.start, c.end));
    if (c.type === 'IHDR') parts.push(chunk);
  }
  return concat(parts);
}

export function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/* ------------------------------------------------------------------ */
/* WebP                                                               */
/* ------------------------------------------------------------------ */

/** Remove EXIF and XMP chunks from a WebP container (and clear the VP8X flags). */
export function stripWebpMetadata(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 12 || ascii(bytes, 0, 4) !== 'RIFF' || ascii(bytes, 8, 4) !== 'WEBP') return bytes;
  const parts: Uint8Array[] = [];
  let i = 12;
  let changed = false;
  while (i + 8 <= bytes.length) {
    const fourcc = ascii(bytes, i, 4);
    const size = (bytes[i + 4]! | (bytes[i + 5]! << 8) | (bytes[i + 6]! << 16) | (bytes[i + 7]! << 24)) >>> 0;
    const end = i + 8 + size + (size & 1);
    if (fourcc === 'EXIF' || fourcc === 'XMP ') {
      changed = true;
    } else if (fourcc === 'VP8X') {
      const chunk = new Uint8Array(bytes.subarray(i, end));
      chunk[8] = chunk[8]! & ~0x0c; // clear EXIF (0x08) and XMP (0x04) flags
      parts.push(chunk);
    } else {
      parts.push(bytes.subarray(i, end));
    }
    i = end;
  }
  if (!changed) return bytes;
  const body = concat(parts);
  const header = new Uint8Array(12);
  header.set([0x52, 0x49, 0x46, 0x46]);
  const total = body.length + 4;
  header[4] = total & 0xff;
  header[5] = (total >> 8) & 0xff;
  header[6] = (total >> 16) & 0xff;
  header[7] = (total >> 24) & 0xff;
  header.set([0x57, 0x45, 0x42, 0x50], 8);
  return concat([header, body]);
}

/* ------------------------------------------------------------------ */
/* Minimum-size padding                                               */
/* ------------------------------------------------------------------ */

/**
 * Grow a JPEG or PNG to at least `minBytes` by adding inert metadata
 * (JPEG COM segments / PNG tEXt chunks). Pixels are untouched. Used for
 * forms that demand a minimum file size (e.g. "20–50 KB").
 */
export function padToMinimumSize(bytes: Uint8Array, minBytes: number): Uint8Array {
  if (bytes.length >= minBytes) return bytes;
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
  if (!isJpeg && !isPng) return bytes;
  let out = bytes;
  let guard = 0;
  while (out.length < minBytes && guard++ < 64) {
    const need = minBytes - out.length;
    if (isJpeg) {
      // COM segment: FF FE, 2-byte length (includes itself), payload ≤ 65533
      const payloadLen = Math.max(1, Math.min(65533, need - 4));
      const seg = new Uint8Array(4 + payloadLen);
      seg[0] = 0xff;
      seg[1] = 0xfe;
      seg[2] = ((payloadLen + 2) >> 8) & 0xff;
      seg[3] = (payloadLen + 2) & 0xff;
      seg.fill(0x20, 4);
      const segs = jpegSegments(out);
      const app0 = segs.find((x) => x.marker === 0xe0);
      const at = app0 ? app0.end : 2;
      out = concat([out.subarray(0, at), seg, out.subarray(at)]);
    } else {
      const payloadLen = Math.max(1, Math.min(1 << 20, need - 12));
      const data = new Uint8Array(payloadLen);
      const key = 'Comment ';
      for (let i = 0; i < key.length; i++) data[i] = key.charCodeAt(i);
      data.fill(0x20, key.length);
      const chunk = makePngChunk('tEXt', data);
      const chunks = pngChunks(out);
      const iend = chunks.find((c) => c.type === 'IEND');
      const at = iend ? iend.start : out.length;
      out = concat([out.subarray(0, at), chunk, out.subarray(at)]);
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* helpers                                                            */
/* ------------------------------------------------------------------ */

export function ascii(bytes: Uint8Array, start: number, len: number): string {
  let s = '';
  for (let i = start; i < start + len && i < bytes.length; i++) s += String.fromCharCode(bytes[i]!);
  return s;
}

export function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

let crcTable: Uint32Array | undefined;
export function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
