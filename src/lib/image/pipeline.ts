/**
 * The image job runner: decode → orient → rotate/flip → crop → resize →
 * encode (with optional target-size search). Runs in the worker.
 */
import { computePlacement, noEnlarge } from '../units';
import { decodeImage, type Decoded } from './decode';
import { encodeImage, encodeGif } from './encode';
import { getJpegExif, insertJpegExif, padToMinimumSize, setExifOrientation, stripJpegMetadata, stripPngMetadata, stripWebpMetadata } from './metadata';
import { applyOrientation, crop as cropRaw, flip, padToCanvas, parseHexColor, rotate, type RawImage } from './raw';
import { resample } from './resample';
import { addBorder, applyWatermark } from './overlay';
import { fitToTargetSize } from './target-size';
import { formatInfo, type ImageJob, type JobOutput, type JobSource } from './types';

export type Progress = (p: number) => void;

async function loadSource(source: JobSource, allFrames: boolean): Promise<Decoded> {
  if (source.kind === 'raw') {
    return { frames: [source.image], width: source.image.width, height: source.image.height, mime: source.type, animated: false };
  }
  return decodeImage(new Uint8Array(source.bytes), source.name, { allFrames });
}

function transformFrame(frame: RawImage, job: ImageJob, orientation: number | undefined): RawImage {
  let img = frame;
  if (job.autoOrient) img = applyOrientation(img, orientation);
  img = rotate(img, job.rotate);
  img = flip(img, job.flipH, job.flipV);
  if (job.crop) img = cropRaw(img, job.crop);
  return img;
}

async function resizeFrame(img: RawImage, job: ImageJob): Promise<RawImage> {
  const spec = job.resize;
  if (!spec) return img;
  let target = { width: Math.max(1, Math.round(spec.width)), height: Math.max(1, Math.round(spec.height)) };
  if (spec.noEnlarge) target = noEnlarge(img, target);
  const p = computePlacement(img, target, spec.fit);
  if (spec.fit === 'stretch') return resample(img, p.canvas.width, p.canvas.height);
  if (spec.fit === 'cover') {
    const cropped = cropRaw(img, { x: p.sx, y: p.sy, width: p.sw, height: p.sh });
    return resample(cropped, p.canvas.width, p.canvas.height);
  }
  // contain
  const scaled = await resample(img, p.dw, p.dh);
  if (p.dw === p.canvas.width && p.dh === p.canvas.height) return scaled;
  const bg = spec.background ? parseHexColor(spec.background) : null;
  return padToCanvas(scaled, p.canvas.width, p.canvas.height, bg, p.dx, p.dy);
}

/** Lossless metadata strip for the EXIF tool: no re-encode. */
function losslessStrip(source: JobSource): JobOutput | null {
  if (source.kind !== 'bytes') return null;
  const bytes = new Uint8Array(source.bytes);
  let out: Uint8Array | null = null;
  let mime = source.type;
  let ext = 'bin';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    out = stripJpegMetadata(bytes, { keepIcc: true });
    mime = 'image/jpeg';
    ext = 'jpg';
  } else if (bytes[0] === 0x89 && bytes[1] === 0x50) {
    out = stripPngMetadata(bytes, { keepPhys: true });
    mime = 'image/png';
    ext = 'png';
  } else if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[8] === 0x57) {
    out = stripWebpMetadata(bytes);
    mime = 'image/webp';
    ext = 'webp';
  }
  if (!out) return null;
  return { bytes: out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer, mime, ext, width: 0, height: 0 };
}

export async function runImageJob(source: JobSource, job: ImageJob, onProgress: Progress): Promise<JobOutput> {
  if (job.losslessStripOnly) {
    const out = losslessStrip(source);
    if (out) {
      onProgress(100);
      return out;
    }
  }

  onProgress(5);
  const decoded = await loadSource(source, job.frames === 'all');
  onProgress(30);

  const info = formatInfo(job.output.format);
  const frames = decoded.frames;
  const processed: RawImage[] = [];
  for (let i = 0; i < frames.length; i++) {
    const t = transformFrame(frames[i]!, job, decoded.orientation);
    let frame = await resizeFrame(t, job);
    if (job.watermark) frame = await applyWatermark(frame, job.watermark);
    if (job.border) frame = addBorder(frame, job.border);
    processed.push(frame);
    onProgress(30 + Math.round(((i + 1) / frames.length) * 30));
  }

  // Animated GIF → GIF keeps the animation.
  if (job.output.format === 'gif' && processed.length > 1) {
    const bytes = await encodeGif(processed.map((p, i) => ({ ...p, delay: frames[i]!.delay })));
    onProgress(100);
    const first = processed[0]!;
    return { bytes: toArrayBuffer(bytes), mime: info.mime, ext: info.ext, width: first.width, height: first.height, note: `${processed.length} frames` };
  }

  const primary = processed[0]!;
  let result: { bytes: Uint8Array; width: number; height: number; quality?: number; note?: string };

  if (job.targetSize) {
    const ts = job.targetSize;
    const r = await fitToTargetSize<RawImage>({
      image: primary,
      width: primary.width,
      height: primary.height,
      maxBytes: ts.maxBytes,
      minBytes: ts.minBytes,
      hasQuality: info.hasQuality && !job.output.lossless,
      // A minimum size wants the best quality the format offers before padding.
      qualityMax: ts.minBytes ? 100 : 95,
      encode: async (img, q) => {
        const e = await encodeImage(img, job.output, q, resample);
        return { bytes: e.bytes.length, payload: e.bytes };
      },
      resize: (img, w, h) => resample(img, w, h),
      onProgress: (f) => onProgress(60 + Math.round(f * 38)),
    });
    let bytes = r.payload as Uint8Array;
    let note: string | undefined;
    if (bytes.length > ts.maxBytes) {
      note = 'Could not reach the target size; closest result kept.';
    } else if (ts.minBytes && bytes.length < ts.minBytes) {
      const padded = padToMinimumSize(bytes, ts.minBytes);
      if (padded.length >= ts.minBytes && padded.length <= ts.maxBytes) {
        bytes = padded;
        note = 'Padded with inert metadata to meet the minimum size.';
      } else {
        note = 'Below the minimum size; this format cannot be padded.';
      }
    }
    result = { bytes, width: r.width, height: r.height, quality: r.quality, note };
  } else {
    const e = await encodeImage(primary, job.output, job.output.quality, resample);
    onProgress(95);
    result = { bytes: e.bytes, width: primary.width, height: primary.height, quality: info.hasQuality ? job.output.quality : undefined };
  }

  // Optionally carry EXIF over (JPEG → JPEG) with orientation reset.
  if (job.output.keepExif && job.output.format === 'jpeg' && source.kind === 'bytes' && decoded.mime === 'image/jpeg') {
    const exif = getJpegExif(new Uint8Array(source.bytes));
    if (exif) {
      const copy = new Uint8Array(exif);
      setExifOrientation(copy, 1);
      result.bytes = insertJpegExif(result.bytes, copy);
    }
  }

  const extras: JobOutput['extras'] = [];
  if (job.frames === 'all' && processed.length > 1) {
    for (let i = 1; i < processed.length; i++) {
      const e = await encodeImage(processed[i]!, job.output, job.output.quality, resample);
      extras.push({ bytes: toArrayBuffer(e.bytes), mime: e.mime, ext: e.ext, suffix: `-${i + 1}` });
    }
  }
  onProgress(100);
  return {
    bytes: toArrayBuffer(result.bytes),
    mime: info.mime,
    ext: info.ext,
    width: result.width,
    height: result.height,
    quality: result.quality,
    note: result.note,
    extras: extras.length ? extras : undefined,
  };
}

function toArrayBuffer(u8: Uint8Array): ArrayBuffer {
  return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer;
}
