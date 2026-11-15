/// <reference lib="webworker" />
import { expose, transfer } from 'comlink';
import { sniffBytes } from '../files/sniff';
import { decodeImage } from './decode';
import { getJpegDpi, getPngDpi } from './metadata';
import { runImageJob } from './pipeline';
import { decodeImage as decodeForSheet } from './decode';
import { applyOrientation, crop as cropRaw, type Rect } from './raw';
import { resample } from './resample';
import { composeSheet, layoutSheet } from './sheet';
import { encodeImage } from './encode';
import { DEFAULT_OUTPUT } from './types';
import { hasAlpha } from './raw';
import type { ImageJob, JobOutput, JobSource, ProbeResult } from './types';

export interface ExifSummary {
  [key: string]: string | number | boolean | undefined;
}

export interface ImageWorkerApi {
  /** Decode just enough to report dimensions, frame count, orientation and DPI. */
  probe(bytes: ArrayBuffer, name: string): Promise<ProbeResult>;
  /** Read EXIF/GPS/XMP tags as a flat, display-ready map. */
  readExif(bytes: ArrayBuffer): Promise<{ tags: ExifSummary; gps?: { latitude: number; longitude: number } }>;
  run(source: JobSource, job: ImageJob, onProgress: (p: number) => void): Promise<JobOutput>;
  /** Passport print sheet: crop → resize to the photo size → tile on a sheet. */
  passportSheet(source: JobSource, spec: PassportSheetSpec, onProgress: (p: number) => void): Promise<JobOutput & { count: number }>;
}

export interface PassportSheetSpec {
  crop?: Rect;
  photo: { widthMm: number; heightMm: number };
  sheet: { widthMm: number; heightMm: number };
  dpi: number;
  gapMm: number;
  marginMm: number;
  copies: number;
  cutLines: boolean;
  format: 'jpeg' | 'png';
  quality: number;
}

const api: ImageWorkerApi = {
  async probe(bytes, name) {
    const u8 = new Uint8Array(bytes);
    const type = sniffBytes(u8, name);
    const decoded = await decodeImage(u8, name, { allFrames: false });
    const first = decoded.frames[0]!;
    return {
      width: decoded.width,
      height: decoded.height,
      type,
      frames: decoded.animated ? 2 : decoded.frames.length,
      orientation: decoded.orientation,
      dpi: decoded.dpi ?? (type === 'image/jpeg' ? getJpegDpi(u8) : type === 'image/png' ? getPngDpi(u8) : undefined),
      hasAlpha: hasAlpha(first),
    };
  },

  async readExif(bytes) {
    const exifr = await import('exifr');
    const raw = (await exifr.parse(bytes, {
      tiff: true,
      exif: true,
      gps: true,
      xmp: true,
      icc: false,
      iptc: true,
      jfif: false,
      ihdr: false,
      mergeOutput: true,
      translateValues: true,
      reviveValues: true,
    })) as Record<string, unknown> | undefined;
    const tags: ExifSummary = {};
    if (raw) {
      for (const [k, v] of Object.entries(raw)) {
        if (v == null) continue;
        if (v instanceof Date) tags[k] = v.toISOString();
        else if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') tags[k] = v;
        else if (Array.isArray(v) && v.length <= 8 && v.every((x) => typeof x === 'number' || typeof x === 'string')) tags[k] = v.join(', ');
        else if (v instanceof Uint8Array) tags[k] = `[${v.length} bytes]`;
        else if (typeof v === 'object') tags[k] = JSON.stringify(v).slice(0, 120);
      }
    }
    const lat = raw?.['latitude'];
    const lon = raw?.['longitude'];
    const gps = typeof lat === 'number' && typeof lon === 'number' ? { latitude: lat, longitude: lon } : undefined;
    return { tags, gps };
  },

  async passportSheet(source, spec, onProgress) {
    onProgress(5);
    let img = source.kind === 'raw' ? source.image : (await decodeForSheet(new Uint8Array(source.bytes), source.name).then((d) => applyOrientation(d.frames[0]!, d.orientation)));
    if (spec.crop) img = cropRaw(img, spec.crop);
    onProgress(30);
    const layout = layoutSheet(spec.photo, spec.sheet, spec.dpi, spec.gapMm, spec.marginMm, spec.copies);
    if (!layout.cells.length) throw new Error('The photo is larger than the sheet.');
    const photo = await resample(img, layout.photoW, layout.photoH);
    onProgress(60);
    const sheet = composeSheet(photo, layout, spec.cutLines);
    onProgress(80);
    const e = await encodeImage(sheet, { ...DEFAULT_OUTPUT, format: spec.format, quality: spec.quality, dpi: spec.dpi, pngOptimise: 1 });
    onProgress(100);
    const bytes = e.bytes.buffer.slice(e.bytes.byteOffset, e.bytes.byteOffset + e.bytes.byteLength) as ArrayBuffer;
    return transfer({ bytes, mime: e.mime, ext: e.ext, width: sheet.width, height: sheet.height, count: layout.cells.length, note: `${layout.cells.length} photos, ${layout.photoW}×${layout.photoH} px each` }, [bytes]);
  },

  async run(source, job, onProgress) {
    const out = await runImageJob(source, job, (p) => onProgress(p));
    const transferables: ArrayBuffer[] = [out.bytes, ...(out.extras?.map((e) => e.bytes) ?? [])];
    return transfer(out, transferables);
  },
};

expose(api);
