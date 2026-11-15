/**
 * Decode any supported container into RGBA frames. Runs inside the worker.
 * SVG is the one format decoded on the main thread (needs the DOM); the
 * engine sends it in as an already-rasterised `raw` source.
 */
import { sniffBytes } from '../files/sniff';
import { codecs } from './codecs';
import { decodeBmp, parseIco } from './codecs-simple';
import { getJpegDpi, getPngDpi } from './metadata';
import { createRaw, type RawImage } from './raw';

export interface DecodedFrame extends RawImage {
  /** Frame delay in ms (animated GIF). */
  delay?: number;
}

export interface Decoded {
  frames: DecodedFrame[];
  width: number;
  height: number;
  mime: string;
  animated: boolean;
  dpi?: number;
  /** EXIF orientation 1..8 when present. */
  orientation?: number;
}

export class UnsupportedFormatError extends Error {
  constructor(mime: string) {
    super(`Unsupported image format: ${mime}`);
    this.name = 'UnsupportedFormatError';
  }
}

async function readOrientation(bytes: Uint8Array): Promise<number | undefined> {
  try {
    const exifr = await import('exifr');
    const o = await exifr.orientation(bytes);
    return typeof o === 'number' ? o : undefined;
  } catch {
    return undefined;
  }
}

function toRaw(img: { data: Uint8ClampedArray | Uint8Array; width: number; height: number }): RawImage {
  const data = img.data instanceof Uint8ClampedArray ? img.data : new Uint8ClampedArray(img.data.buffer, img.data.byteOffset, img.data.byteLength);
  return { data, width: img.width, height: img.height };
}

export async function decodeImage(bytes: Uint8Array, filename = '', opts: { allFrames?: boolean } = {}): Promise<Decoded> {
  const mime = sniffBytes(bytes, filename);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const single = (raw: RawImage, extra: Partial<Decoded> = {}): Decoded => ({
    frames: [raw],
    width: raw.width,
    height: raw.height,
    mime,
    animated: false,
    ...extra,
  });

  switch (mime) {
    case 'image/jpeg': {
      const decode = await codecs.jpegDecode();
      const [img, orientation] = await Promise.all([decode(buffer, { preserveOrientation: false }), readOrientation(bytes)]);
      return single(toRaw(img), { orientation, dpi: getJpegDpi(bytes) });
    }
    case 'image/png': {
      const decode = await codecs.pngDecode();
      const img = await decode(buffer);
      return single(toRaw(img as ImageData), { dpi: getPngDpi(bytes) });
    }
    case 'image/webp': {
      const decode = await codecs.webpDecode();
      const img = await decode(buffer);
      return single(toRaw(img), { orientation: await readOrientation(bytes) });
    }
    case 'image/avif': {
      const decode = await codecs.avifDecode();
      const img = await decode(buffer);
      if (!img) throw new Error('AVIF decoding failed');
      return single(toRaw(img as ImageData));
    }
    case 'image/heic': {
      const mod = await codecs.heif();
      const decoder = new mod.HeifDecoder();
      const images = decoder.decode(bytes);
      if (!images.length) throw new Error('HEIC file contains no image');
      const image = images[0]!;
      const width = image.get_width();
      const height = image.get_height();
      const raw = await new Promise<RawImage>((resolve, reject) => {
        image.display({ data: new Uint8ClampedArray(width * height * 4), width, height }, (r) => {
          if (!r) reject(new Error('HEIC decoding failed'));
          else resolve({ data: r.data, width: r.width, height: r.height });
        });
      });
      for (const im of images) im.free?.();
      // libheif already applies the irot/imir transforms; EXIF orientation is informative only.
      return single(raw);
    }
    case 'image/gif': {
      const { parseGIF, decompressFrames } = await import('gifuct-js');
      const gif = parseGIF(buffer);
      const frames = decompressFrames(gif, true);
      if (!frames.length) throw new Error('GIF contains no frames');
      const width = gif.lsd.width;
      const height = gif.lsd.height;
      const out: DecodedFrame[] = [];
      let canvas = createRaw(width, height);
      let previous: Uint8ClampedArray | undefined;
      const wanted = opts.allFrames ? frames : frames.slice(0, 1);
      for (const f of wanted) {
        if (f.disposalType === 3) previous = new Uint8ClampedArray(canvas.data);
        // composite patch
        const { left, top, width: fw, height: fh } = f.dims;
        for (let y = 0; y < fh; y++) {
          const cy = top + y;
          if (cy >= height) break;
          for (let x = 0; x < fw; x++) {
            const cx = left + x;
            if (cx >= width) break;
            const si = (y * fw + x) * 4;
            if (f.patch[si + 3] === 0) continue;
            const di = (cy * width + cx) * 4;
            canvas.data[di] = f.patch[si]!;
            canvas.data[di + 1] = f.patch[si + 1]!;
            canvas.data[di + 2] = f.patch[si + 2]!;
            canvas.data[di + 3] = f.patch[si + 3]!;
          }
        }
        out.push({ data: new Uint8ClampedArray(canvas.data), width, height, delay: f.delay || 100 });
        if (f.disposalType === 2) {
          for (let y = 0; y < f.dims.height; y++) {
            const cy = top + y;
            if (cy >= height) break;
            canvas.data.fill(0, (cy * width + left) * 4, (cy * width + Math.min(width, left + fw)) * 4);
          }
        } else if (f.disposalType === 3 && previous) {
          canvas = { data: previous, width, height };
        }
      }
      return { frames: out, width, height, mime, animated: frames.length > 1 };
    }
    case 'image/bmp':
      return single(decodeBmp(bytes));
    case 'image/x-icon': {
      const entries = parseIco(bytes);
      if (!entries.length) throw new Error('ICO contains no images');
      const frames: DecodedFrame[] = [];
      const wanted = opts.allFrames ? entries : entries.slice(0, 1);
      for (const e of wanted) {
        if (e.isPng) {
          const decode = await codecs.pngDecode();
          frames.push(toRaw((await decode(e.bytes.buffer.slice(e.bytes.byteOffset, e.bytes.byteOffset + e.bytes.byteLength) as ArrayBuffer)) as ImageData));
        } else {
          frames.push(decodeBmp(e.bytes, true));
        }
      }
      const first = frames[0]!;
      return { frames, width: first.width, height: first.height, mime, animated: false };
    }
    case 'image/tiff': {
      const UTIF = (await import('utif')).default;
      const ifds = UTIF.decode(buffer);
      if (!ifds.length) throw new Error('TIFF contains no pages');
      const wanted = opts.allFrames ? ifds : ifds.slice(0, 1);
      const frames: DecodedFrame[] = [];
      for (const ifd of wanted) {
        UTIF.decodeImage(buffer, ifd);
        const rgba = UTIF.toRGBA8(ifd);
        frames.push({ data: new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength), width: ifd.width, height: ifd.height });
      }
      const first = frames[0]!;
      const xres = (ifds[0] as Record<string, unknown>)['t282'] as number[] | undefined;
      const dpi = xres && xres[0] ? Math.round(xres[0]) : undefined;
      return { frames, width: first.width, height: first.height, mime, animated: false, dpi };
    }
    default:
      throw new UnsupportedFormatError(mime);
  }
}
