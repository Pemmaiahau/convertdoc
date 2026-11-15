import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  getJpegDpi,
  getJpegExif,
  getPngDpi,
  insertJpegExif,
  jpegSegments,
  pngChunks,
  setExifOrientation,
  setJpegDpi,
  setPngDpi,
  stripJpegMetadata,
  stripPngMetadata,
  stripWebpMetadata,
  padToMinimumSize,
} from '@/lib/image/metadata';
import { decodeBmp, encodeBmp, encodeIco, encodeTiff, parseIco } from '@/lib/image/codecs-simple';
import { sniffBytes } from '@/lib/files/sniff';

const fixture = (n: string) => new Uint8Array(readFileSync(fileURLToPath(new URL(`../fixtures/${n}`, import.meta.url))));

describe('JPEG metadata', () => {
  it('walks segments and reads/writes JFIF DPI', () => {
    const jpg = fixture('sample.jpg');
    const segs = jpegSegments(jpg);
    expect(segs.map((s) => s.marker.toString(16))).toEqual(expect.arrayContaining(['e0', 'db', 'c0', 'c4', 'da']));
    // the hand-made fixture declares JFIF units=0 (aspect ratio only) → no DPI
    expect(getJpegDpi(jpg)).toBeUndefined();
    const out = setJpegDpi(jpg, 300);
    expect(getJpegDpi(out)).toBe(300);
    expect(out.length).toBe(jpg.length);
  });
  it('strips and re-inserts EXIF, resetting orientation', () => {
    const jpg = fixture('exif.jpg');
    const exif = getJpegExif(jpg);
    expect(exif).not.toBeNull();
    const stripped = stripJpegMetadata(jpg);
    expect(getJpegExif(stripped)).toBeNull();
    expect(stripped.length).toBeLessThan(jpg.length);
    expect(sniffBytes(stripped)).toBe('image/jpeg');
    const copy = new Uint8Array(exif!);
    expect(setExifOrientation(copy, 1)).toBe(true);
    const re = insertJpegExif(stripped, copy);
    const again = getJpegExif(re)!;
    expect(again.length).toBe(copy.length);
    // orientation tag now 1
    const little = again[0] === 0x49;
    const dv = new DataView(again.buffer, again.byteOffset);
    const ifd0 = dv.getUint32(4, little);
    const count = dv.getUint16(ifd0, little);
    let found = 0;
    for (let i = 0; i < count; i++) {
      const e = ifd0 + 2 + i * 12;
      if (dv.getUint16(e, little) === 0x0112) found = dv.getUint16(e + 8, little);
    }
    expect(found).toBe(1);
  });
  it('adds a JFIF segment when missing', () => {
    const jpg = fixture('exif.jpg');
    const noApp0 = stripJpegMetadata(jpg);
    const withoutJfif = new Uint8Array([...noApp0.subarray(0, 2), ...noApp0.subarray(jpegSegments(noApp0).find((s) => s.marker === 0xe0)!.end)]);
    expect(getJpegDpi(withoutJfif)).toBeUndefined();
    expect(getJpegDpi(setJpegDpi(withoutJfif, 150))).toBe(150);
  });
});

describe('PNG metadata', () => {
  it('reads and writes pHYs', () => {
    const png = fixture('sample.png');
    expect(pngChunks(png).map((c) => c.type)).toEqual(['IHDR', 'pHYs', 'IDAT', 'IEND']);
    expect(getPngDpi(png)).toBe(96);
    const out = setPngDpi(png, 300);
    expect(getPngDpi(out)).toBe(300);
    expect(pngChunks(out).filter((c) => c.type === 'pHYs')).toHaveLength(1);
    const stripped = stripPngMetadata(out);
    expect(getPngDpi(stripped)).toBeUndefined();
    expect(getPngDpi(stripPngMetadata(out, { keepPhys: true }))).toBe(300);
  });
});

describe('WebP metadata', () => {
  it('removes EXIF/XMP chunks and fixes the RIFF size', () => {
    const chunk = (fourcc: string, data: number[]) => [...fourcc].map((c) => c.charCodeAt(0)).concat([data.length, 0, 0, 0], data, data.length % 2 ? [0] : []);
    const body = [...chunk('VP8X', [0x0c, 0, 0, 0, 1, 0, 0, 1, 0, 0]), ...chunk('EXIF', [1, 2, 3]), ...chunk('VP8 ', [9, 9, 9, 9])];
    const riff = [0x52, 0x49, 0x46, 0x46, body.length + 4, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, ...body];
    const out = stripWebpMetadata(new Uint8Array(riff));
    expect(String.fromCharCode(...out.subarray(0, 4))).toBe('RIFF');
    expect(out.length).toBe(riff.length - 12);
    expect(out.indexOf(0x45)).toBeGreaterThan(-1);
    expect(Array.from(out).join(',')).not.toContain([0x45, 0x58, 0x49, 0x46].join(','));
    // VP8X flags cleared
    expect(out[20]! & 0x0c).toBe(0);
  });
});

describe('simple codecs', () => {
  const img = { width: 2, height: 2, data: new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 0, 10, 20, 30, 255]) };
  it('BMP round-trips 32-bit with alpha', () => {
    const bmp = encodeBmp(img, 300);
    expect(sniffBytes(bmp)).toBe('image/bmp');
    const back = decodeBmp(bmp);
    expect(back.width).toBe(2);
    expect(Array.from(back.data)).toEqual(Array.from(img.data));
  });
  it('decodes the 24-bit fixture', () => {
    const back = decodeBmp(fixture('sample.bmp'));
    expect([back.width, back.height]).toEqual([2, 2]);
    expect(Array.from(back.data.slice(0, 4))).toEqual([0, 0, 255, 255]); // top-left is blue (rows are stored bottom-up)
    expect(Array.from(back.data.slice(8, 12))).toEqual([255, 0, 0, 255]); // bottom-left red
  });
  it('ICO container round-trips', () => {
    const png = fixture('sample.png');
    const ico = encodeIco([
      { width: 16, height: 16, png },
      { width: 256, height: 256, png },
    ]);
    expect(sniffBytes(ico)).toBe('image/x-icon');
    const entries = parseIco(ico);
    expect(entries).toHaveLength(2);
    expect(entries[0]!.width).toBe(256);
    expect(entries[0]!.isPng).toBe(true);
    expect(entries[0]!.bytes.length).toBe(png.length);
  });
  it('writes a multi-page TIFF with valid structure', () => {
    const tiff = encodeTiff([img, img], 300);
    expect(sniffBytes(tiff)).toBe('image/tiff');
    const dv = new DataView(tiff.buffer);
    const ifd0 = dv.getUint32(4, true);
    const count = dv.getUint16(ifd0, true);
    expect(count).toBe(14);
    const next = dv.getUint32(ifd0 + 2 + count * 12, true);
    expect(next).toBeGreaterThan(ifd0);
    const next2 = dv.getUint32(next + 2 + count * 12, true);
    expect(next2).toBe(0);
  });
});

describe('padToMinimumSize', () => {
  it('pads JPEG with COM segments and keeps it valid', () => {
    const jpg = fixture('photo.jpg');
    const out = padToMinimumSize(jpg, 150_000);
    expect(out.length).toBeGreaterThanOrEqual(150_000);
    expect(out.length).toBeLessThan(150_000 + 70_000);
    expect(sniffBytes(out)).toBe('image/jpeg');
    expect(jpegSegments(out).filter((s) => s.marker === 0xfe).length).toBeGreaterThanOrEqual(2);
    expect(getJpegExif(out)).toBeNull();
    expect(padToMinimumSize(jpg, 10)).toBe(jpg);
  });
  it('pads PNG with a tEXt chunk before IEND', () => {
    const png = fixture('sample.png');
    const out = padToMinimumSize(png, 20_000);
    expect(out.length).toBeGreaterThanOrEqual(20_000);
    const types = pngChunks(out).map((c) => c.type);
    expect(types[types.length - 1]).toBe('IEND');
    expect(types).toContain('tEXt');
  });
});
