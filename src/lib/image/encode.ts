/**
 * Encode RGBA pixels to a container. Runs inside the worker.
 */
import { codecs } from './codecs';
import { encodeBmp, encodeIco, encodeTiff } from './codecs-simple';
import { setJpegDpi, setPngDpi } from './metadata';
import { flattenAlpha, hasAlpha, parseHexColor, type RawImage } from './raw';
import { formatInfo, type OutputFormat, type OutputSpec } from './types';

export interface EncodeResult {
  bytes: Uint8Array;
  mime: string;
  ext: string;
}

/** Encode one frame. `quality` overrides `spec.quality` (used by the target-size search). */
export async function encodeImage(
  img: RawImage,
  spec: OutputSpec,
  quality: number = spec.quality,
  resizeFn?: (img: RawImage, w: number, h: number) => Promise<RawImage>,
): Promise<EncodeResult> {
  const info = formatInfo(spec.format);
  const q = Math.max(1, Math.min(100, Math.round(quality)));
  let source = img;
  if (!info.hasAlpha && hasAlpha(img)) source = flattenAlpha(img, parseHexColor(spec.background));

  switch (spec.format) {
    case 'jpeg': {
      const encode = await codecs.jpegEncode();
      const buf = await encode(toImageData(source), { quality: q, progressive: true, optimize_coding: true });
      let bytes: Uint8Array = new Uint8Array(buf);
      if (spec.dpi) bytes = setJpegDpi(bytes, spec.dpi);
      return { bytes, mime: info.mime, ext: info.ext };
    }
    case 'png': {
      let bytes: Uint8Array;
      if (spec.pngOptimise > 0) {
        const optimise = await codecs.oxipng();
        bytes = new Uint8Array(optimise(source.data, source.width, source.height, Math.min(6, spec.pngOptimise), false, true));
      } else {
        const encode = await codecs.pngEncode();
        bytes = new Uint8Array(await encode(toImageData(source) as unknown as Parameters<typeof encode>[0]));
      }
      if (spec.dpi) bytes = setPngDpi(bytes, spec.dpi);
      return { bytes, mime: info.mime, ext: info.ext };
    }
    case 'webp': {
      const encode = await codecs.webpEncode();
      const buf = await encode(toImageData(source), spec.lossless ? { lossless: 1, quality: 100, exact: 1 } : { quality: q, method: 4 });
      return { bytes: new Uint8Array(buf), mime: info.mime, ext: info.ext };
    }
    case 'avif': {
      const encode = await codecs.avifEncode();
      const speed = Math.max(0, Math.min(10, spec.avifSpeed ?? 6));
      const buf = spec.lossless ? encode(source, { quality: 100, qualityAlpha: 100, speed, subsample: 3 }) : encode(source, { quality: q, qualityAlpha: Math.max(q, 50), speed });
      return { bytes: new Uint8Array(buf), mime: info.mime, ext: info.ext };
    }
    case 'gif': {
      const bytes = await encodeGif([source]);
      return { bytes, mime: info.mime, ext: info.ext };
    }
    case 'bmp':
      return { bytes: encodeBmp(source, spec.dpi ?? 96), mime: info.mime, ext: info.ext };
    case 'tiff':
      return { bytes: encodeTiff([source], spec.dpi ?? 72), mime: info.mime, ext: info.ext };
    case 'ico': {
      const sizes = (spec.icoSizes.length ? spec.icoSizes : [16, 32, 48]).filter((s) => s >= 8 && s <= 256).sort((a, b) => a - b);
      const encodePng = await codecs.pngEncode();
      const entries: { width: number; height: number; png: Uint8Array }[] = [];
      for (const size of sizes) {
        const square = await squareFit(source, size, resizeFn);
        const pngBuf: ArrayBuffer = await encodePng(toImageData(square) as unknown as Parameters<typeof encodePng>[0]);
        entries.push({ width: size, height: size, png: new Uint8Array(pngBuf) });
      }
      return { bytes: encodeIco(entries), mime: info.mime, ext: info.ext };
    }
  }
}

/** Encode several frames as an animated (or static) GIF with gifenc. */
export async function encodeGif(frames: { data: Uint8ClampedArray; width: number; height: number; delay?: number }[]): Promise<Uint8Array> {
  const { GIFEncoder, quantize, applyPalette } = await import('gifenc');
  const gif = GIFEncoder();
  for (const f of frames) {
    const rgba = new Uint8Array(f.data.buffer, f.data.byteOffset, f.data.byteLength);
    const transparent = hasAlpha(f);
    const palette = quantize(rgba, 256, { format: transparent ? 'rgba4444' : 'rgb565' });
    const index = applyPalette(rgba, palette, transparent ? 'rgba4444' : 'rgb565');
    gif.writeFrame(index, f.width, f.height, {
      palette,
      delay: f.delay ?? 0,
      transparent,
      transparentIndex: transparent ? 0 : undefined,
      repeat: frames.length > 1 ? 0 : undefined,
    });
  }
  gif.finish();
  return gif.bytes();
}

export function toImageData(img: RawImage): ImageData {
  if (typeof ImageData !== 'undefined') return new ImageData(img.data as Uint8ClampedArray<ArrayBuffer>, img.width, img.height);
  return { data: img.data, width: img.width, height: img.height, colorSpace: 'srgb' } as ImageData;
}

/** Fit the image into a transparent square of `size` (for favicons). */
async function squareFit(img: RawImage, size: number, resizeFn?: (img: RawImage, w: number, h: number) => Promise<RawImage>): Promise<RawImage> {
  const scale = Math.min(size / img.width, size / img.height);
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const { padToCanvas, scaleNearest } = await import('./raw');
  const scaled = resizeFn ? await resizeFn(img, w, h) : scaleNearest(img, w, h);
  if (w === size && h === size) return scaled;
  return padToCanvas(scaled, size, size, null, Math.round((size - w) / 2), Math.round((size - h) / 2));
}

export function mimeForFormat(format: OutputFormat): string {
  return formatInfo(format).mime;
}
