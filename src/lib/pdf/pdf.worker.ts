/// <reference lib="webworker" />
/**
 * PDF worker: every structural operation runs here with pdf-lib, and
 * password protection/removal runs through qpdf compiled to WebAssembly.
 */
import { expose, transfer } from 'comlink';
import {
  PDFDocument,
  PDFTextField,
  PDFCheckBox,
  PDFRadioGroup,
  PDFDropdown,
  PDFOptionList,
  PDFButton,
  PDFSignature,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFDict,
  PDFArray,
  StandardFonts,
  degrees,
  rgb,
  pushGraphicsState,
  popGraphicsState,
  moveTo,
  lineTo,
  closePath,
  clip,
  endPath,
  type PDFPage,
  type PDFImage,
} from 'pdf-lib';
import { unzlibSync, zlibSync } from 'fflate';
import { codecs } from '../image/codecs';
import { resample } from '../image/resample';
import { parseHexColor, type RawImage } from '../image/raw';
import { displayBoxToUser, fitBox, gridCells, resolvePage } from './page-sizes';
import type { EditRequest, EditResult } from './edit-types';
import type {
  CompressPreset,
  CompressResult,
  ExtractedImage,
  ImagePlacement,
  ImagesToPdfOptions,
  OrganisePage,
  PageNumberOptions,
  PdfInfo,
  PdfMetadata,
  ProtectOptions,
  WatermarkOptions,
  StampPlacement,
  FormField,
  FormValue,
} from './types';

type Progress = (p: number) => void;

export interface PdfWorkerApi {
  info(bytes: ArrayBuffer): Promise<PdfInfo>;
  split(bytes: ArrayBuffer, groups: number[][], onProgress: Progress): Promise<ArrayBuffer[]>;
  splitBySize(bytes: ArrayBuffer, maxBytes: number, onProgress: Progress): Promise<{ parts: ArrayBuffer[]; groups: number[][] }>;
  merge(docs: { bytes: ArrayBuffer; kind: 'pdf' | 'jpeg' | 'png' }[], onProgress: Progress): Promise<ArrayBuffer>;
  organise(bytes: ArrayBuffer, pages: OrganisePage[]): Promise<ArrayBuffer>;
  rotate(bytes: ArrayBuffer, degreesCw: number, pages: number[]): Promise<ArrayBuffer>;
  pageNumbers(bytes: ArrayBuffer, opts: PageNumberOptions): Promise<ArrayBuffer>;
  watermark(bytes: ArrayBuffer, opts: WatermarkOptions): Promise<ArrayBuffer>;
  setMetadata(bytes: ArrayBuffer, meta: PdfMetadata, flatten: boolean): Promise<ArrayBuffer>;
  compress(bytes: ArrayBuffer, preset: CompressPreset, onProgress: Progress): Promise<CompressResult>;
  extractImages(bytes: ArrayBuffer, onProgress: Progress): Promise<ExtractedImage[]>;
  imagesToPdf(images: ImagePlacement[], opts: ImagesToPdfOptions, onProgress: Progress): Promise<ArrayBuffer>;
  protect(bytes: ArrayBuffer, opts: ProtectOptions): Promise<ArrayBuffer>;
  unlock(bytes: ArrayBuffer, password: string): Promise<ArrayBuffer>;
  /** Draw a PNG/JPEG (signature) at relative positions on pages. */
  stampImage(bytes: ArrayBuffer, image: { bytes: ArrayBuffer; kind: 'png' | 'jpeg' }, placements: StampPlacement[]): Promise<ArrayBuffer>;
  formFields(bytes: ArrayBuffer): Promise<FormField[]>;
  /** For each item: can its text be written with the font (no font = standard 14)? */
  checkText(items: { text: string; font?: ArrayBuffer }[]): Promise<boolean[]>;
  editPdf(bytes: ArrayBuffer, request: EditRequest): Promise<EditResult>;
  fillForm(bytes: ArrayBuffer, values: Record<string, FormValue>, flatten: boolean): Promise<ArrayBuffer>;
}

const SAVE_OPTS = { useObjectStreams: true, updateFieldAppearances: false } as const;

async function load(bytes: ArrayBuffer, ignoreEncryption = false) {
  try {
    return await PDFDocument.load(bytes, { ignoreEncryption, updateMetadata: false, throwOnInvalidObject: false });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/encrypted/i.test(msg)) throw new Error('This PDF is password-protected. Unlock it first.');
    throw new Error('The PDF could not be read. It may be corrupted.');
  }
}

function toBuffer(u8: Uint8Array): ArrayBuffer {
  return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer;
}

function pageList(pages: number[], count: number): number[] {
  const list = pages.length ? pages : Array.from({ length: count }, (_, i) => i + 1);
  return list.filter((p) => p >= 1 && p <= count);
}

function visualSize(page: PDFPage) {
  const { width, height } = page.getSize();
  const rot = ((page.getRotation().angle % 360) + 360) % 360;
  return rot === 90 || rot === 270 ? { width: height, height: width, rotation: rot } : { width, height, rotation: rot };
}

/* ------------------------------------------------------------------ */
/* Info / metadata                                                     */
/* ------------------------------------------------------------------ */

function readMetadata(doc: PDFDocument): PdfMetadata {
  const str = (fn: () => string | undefined) => {
    try {
      return fn() || undefined;
    } catch {
      return undefined;
    }
  };
  const date = (fn: () => Date | undefined) => {
    try {
      const d = fn();
      return d ? d.toISOString() : undefined;
    } catch {
      return undefined;
    }
  };
  return {
    title: str(() => doc.getTitle()),
    author: str(() => doc.getAuthor()),
    subject: str(() => doc.getSubject()),
    keywords: str(() => doc.getKeywords()),
    creator: str(() => doc.getCreator()),
    producer: str(() => doc.getProducer()),
    creationDate: date(() => doc.getCreationDate()),
    modificationDate: date(() => doc.getModificationDate()),
  };
}

function countImages(doc: PDFDocument): number {
  let n = 0;
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream && obj.dict.get(PDFName.of('Subtype')) === PDFName.of('Image')) n++;
  }
  return n;
}

/* ------------------------------------------------------------------ */
/* Image XObject helpers (compress / extract)                           */
/* ------------------------------------------------------------------ */

interface ImageStreamInfo {
  ref: ReturnType<PDFDocument['context']['enumerateIndirectObjects']>[number][0];
  stream: PDFRawStream;
  width: number;
  height: number;
  filter: string | undefined;
  colorSpace: string | undefined;
  bpc: number;
  hasMask: boolean;
}

function imageStreams(doc: PDFDocument): ImageStreamInfo[] {
  const out: ImageStreamInfo[] = [];
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const d = obj.dict;
    if (d.get(PDFName.of('Subtype')) !== PDFName.of('Image')) continue;
    const w = d.get(PDFName.of('Width'));
    const h = d.get(PDFName.of('Height'));
    if (!(w instanceof PDFNumber) || !(h instanceof PDFNumber)) continue;
    let filter = d.get(PDFName.of('Filter'));
    if (filter instanceof PDFArray) filter = filter.size() === 1 ? filter.get(0) : undefined;
    const cs = d.get(PDFName.of('ColorSpace'));
    const bpc = d.get(PDFName.of('BitsPerComponent'));
    out.push({
      ref,
      stream: obj,
      width: w.asNumber(),
      height: h.asNumber(),
      filter: filter instanceof PDFName ? filter.decodeText() : undefined,
      colorSpace: cs instanceof PDFName ? cs.decodeText() : cs instanceof PDFArray ? 'array' : undefined,
      bpc: bpc instanceof PDFNumber ? bpc.asNumber() : 8,
      hasMask: d.has(PDFName.of('SMask')) || d.has(PDFName.of('Mask')),
    });
  }
  return out;
}

/** Undo PNG predictors (Predictor >= 10) on inflated data. */
function unpredictPng(data: Uint8Array, colors: number, bpc: number, columns: number): Uint8Array {
  const bpp = Math.max(1, Math.ceil((colors * bpc) / 8));
  const rowLen = Math.ceil((colors * bpc * columns) / 8);
  const rows = Math.floor(data.length / (rowLen + 1));
  const out = new Uint8Array(rows * rowLen);
  let prev = new Uint8Array(rowLen);
  for (let r = 0; r < rows; r++) {
    const ft = data[r * (rowLen + 1)]!;
    const src = data.subarray(r * (rowLen + 1) + 1, (r + 1) * (rowLen + 1));
    const row = out.subarray(r * rowLen, (r + 1) * rowLen);
    for (let i = 0; i < rowLen; i++) {
      const a = i >= bpp ? row[i - bpp]! : 0;
      const b = prev[i]!;
      const c = i >= bpp ? prev[i - bpp]! : 0;
      let v = src[i]!;
      switch (ft) {
        case 1:
          v += a;
          break;
        case 2:
          v += b;
          break;
        case 3:
          v += (a + b) >> 1;
          break;
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
          break;
        }
      }
      row[i] = v & 0xff;
    }
    prev = row;
  }
  return out;
}

/** Decode a Flate image (DeviceRGB/DeviceGray, 8 bpc) to RGBA. */
function decodeFlateImage(info: ImageStreamInfo): RawImage | null {
  if (info.bpc !== 8) return null;
  const colors = info.colorSpace === 'DeviceRGB' ? 3 : info.colorSpace === 'DeviceGray' ? 1 : 0;
  if (!colors) return null;
  let data: Uint8Array;
  try {
    data = unzlibSync(info.stream.contents);
  } catch {
    return null;
  }
  const parms = info.stream.dict.get(PDFName.of('DecodeParms'));
  if (parms instanceof PDFDict) {
    const pred = parms.get(PDFName.of('Predictor'));
    const p = pred instanceof PDFNumber ? pred.asNumber() : 1;
    if (p >= 10) data = unpredictPng(data, colors, 8, info.width);
    else if (p !== 1) return null;
  }
  const n = info.width * info.height;
  if (data.length < n * colors) return null;
  const rgba = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    if (colors === 3) {
      rgba[i * 4] = data[i * 3]!;
      rgba[i * 4 + 1] = data[i * 3 + 1]!;
      rgba[i * 4 + 2] = data[i * 3 + 2]!;
    } else {
      rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = data[i]!;
    }
    rgba[i * 4 + 3] = 255;
  }
  return { data: rgba, width: info.width, height: info.height };
}

async function decodeImageStream(info: ImageStreamInfo): Promise<RawImage | null> {
  if (info.filter === 'DCTDecode') {
    try {
      const decode = await codecs.jpegDecode();
      const img = await decode(toBuffer(info.stream.contents), { preserveOrientation: false });
      return { data: img.data, width: img.width, height: img.height };
    } catch {
      return null;
    }
  }
  if (info.filter === 'FlateDecode' || info.filter === undefined) return decodeFlateImage(info);
  return null;
}

const PRESETS: Record<CompressPreset, { maxDim: number; quality: number; minPixels: number }> = {
  low: { maxDim: 2000, quality: 80, minPixels: 400 * 400 },
  medium: { maxDim: 1400, quality: 65, minPixels: 250 * 250 },
  high: { maxDim: 900, quality: 50, minPixels: 150 * 150 },
};

/* ------------------------------------------------------------------ */
/* qpdf                                                                */
/* ------------------------------------------------------------------ */

interface QpdfModule {
  FS: {
    writeFile(path: string, data: Uint8Array): void;
    readFile(path: string): Uint8Array;
    unlink(path: string): void;
  };
  callMain(args: string[]): number;
}

let qpdfModule: Promise<QpdfModule> | undefined;
let qpdfLog: string[] = [];

async function getQpdf(): Promise<QpdfModule> {
  qpdfModule ??= (async () => {
    const [{ default: createModule }, { default: wasmUrl }] = await Promise.all([
      import('@neslinesli93/qpdf-wasm'),
      import('@neslinesli93/qpdf-wasm/dist/qpdf.wasm?url'),
    ]);
    const factory = createModule as unknown as (opts: Record<string, unknown>) => Promise<QpdfModule>;
    return factory({
      locateFile: () => wasmUrl,
      noInitialRun: true,
      print: (line: string) => qpdfLog.push(line),
      printErr: (line: string) => qpdfLog.push(line),
    });
  })();
  return qpdfModule;
}

async function runQpdf(input: ArrayBuffer, args: string[], context: 'protect' | 'unlock' = 'protect'): Promise<ArrayBuffer> {
  const q = await getQpdf();
  const inPath = `/in-${Date.now()}.pdf`;
  const outPath = `/out-${Date.now()}.pdf`;
  q.FS.writeFile(inPath, new Uint8Array(input));
  qpdfLog = [];
  let code: number;
  try {
    code = q.callMain([...args, inPath, outPath]);
  } catch (err) {
    // Emscripten throws ExitStatus on non-zero exit in some builds.
    code = typeof (err as { status?: number })?.status === 'number' ? (err as { status: number }).status : 2;
  }
  let out: Uint8Array | undefined;
  try {
    out = q.FS.readFile(outPath);
  } catch {
    out = undefined;
  }
  try {
    q.FS.unlink(inPath);
  } catch {
    /* ignore */
  }
  try {
    q.FS.unlink(outPath);
  } catch {
    /* ignore */
  }
  if (code !== 0 && code !== 3 /* 3 = warnings */) {
    const log = qpdfLog.join('\n');
    if (/invalid password|password/i.test(log) || (context === 'unlock' && code === 2)) {
      throw new Error('Wrong password, or the file is not a readable PDF.');
    }
    throw new Error(log.split('\n').find((l) => l.trim()) || `The PDF could not be processed (qpdf exit ${code}).`);
  }
  if (!out || !out.length) throw new Error('qpdf produced no output');
  return toBuffer(out);
}

/* ------------------------------------------------------------------ */
/* API                                                                 */
/* ------------------------------------------------------------------ */

const api: PdfWorkerApi = {
  async info(bytes) {
    let encrypted = false;
    let doc: PDFDocument;
    try {
      doc = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false });
    } catch (err) {
      if (/encrypted/i.test(String(err))) {
        encrypted = true;
        doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false, throwOnInvalidObject: false });
      } else throw new Error('The PDF could not be read. It may be corrupted.');
    }
    const pages = doc.getPages();
    let hasForm = false;
    try {
      hasForm = doc.getForm().getFields().length > 0;
    } catch {
      hasForm = false;
    }
    return {
      pages: pages.length,
      sizes: pages.map(visualSize),
      encrypted,
      hasForm,
      metadata: readMetadata(doc),
      images: countImages(doc),
    };
  },

  async split(bytes, groups, onProgress) {
    const src = await load(bytes);
    const out: ArrayBuffer[] = [];
    for (let i = 0; i < groups.length; i++) {
      const doc = await PDFDocument.create();
      const idx = groups[i]!.map((p) => p - 1);
      const copied = await doc.copyPages(src, idx);
      copied.forEach((p) => doc.addPage(p));
      const saved = await doc.save(SAVE_OPTS);
      out.push(toBuffer(saved));
      onProgress(Math.round(((i + 1) / groups.length) * 100));
    }
    return transfer(out, out);
  },

  async splitBySize(bytes, maxBytes, onProgress) {
    const src = await load(bytes);
    const count = src.getPageCount();
    const parts: ArrayBuffer[] = [];
    const groups: number[][] = [];
    let start = 0;
    while (start < count) {
      // Grow the group until the saved size would exceed the limit.
      let end = start + 1;
      let best: Uint8Array | undefined;
      let lo = start + 1;
      let hi = count;
      // Binary search the largest end that fits.
      while (lo <= hi) {
        const mid = Math.floor((lo + hi) / 2);
        const doc = await PDFDocument.create();
        const copied = await doc.copyPages(src, Array.from({ length: mid - start }, (_, i) => start + i));
        copied.forEach((p) => doc.addPage(p));
        const saved = await doc.save(SAVE_OPTS);
        if (saved.length <= maxBytes) {
          best = saved;
          end = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      if (!best) {
        // Even a single page is too big: emit it anyway so nothing is lost.
        const doc = await PDFDocument.create();
        const [p] = await doc.copyPages(src, [start]);
        doc.addPage(p!);
        best = await doc.save(SAVE_OPTS);
        end = start + 1;
      }
      parts.push(toBuffer(best));
      groups.push(Array.from({ length: end - start }, (_, i) => start + i + 1));
      start = end;
      onProgress(Math.round((start / count) * 100));
    }
    return transfer({ parts, groups }, parts);
  },

  async merge(docs, onProgress) {
    const out = await PDFDocument.create();
    for (let i = 0; i < docs.length; i++) {
      const d = docs[i]!;
      if (d.kind === 'pdf') {
        const src = await load(d.bytes);
        const copied = await out.copyPages(src, src.getPageIndices());
        copied.forEach((p) => out.addPage(p));
      } else {
        const img = d.kind === 'jpeg' ? await out.embedJpg(d.bytes) : await out.embedPng(d.bytes);
        const page = out.addPage([img.width, img.height]);
        page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
      }
      onProgress(Math.round(((i + 1) / docs.length) * 90));
    }
    const saved = await out.save(SAVE_OPTS);
    onProgress(100);
    return transfer(toBuffer(saved), [toBuffer(saved)]);
  },

  async organise(bytes, pages) {
    const src = await load(bytes);
    const out = await PDFDocument.create();
    const srcIdx = pages.filter((p) => p.src !== 'blank').map((p) => p.src as number);
    const copied = srcIdx.length ? await out.copyPages(src, srcIdx) : [];
    let ci = 0;
    const firstSize = src.getPageCount() ? src.getPage(0).getSize() : { width: 595.28, height: 841.89 };
    for (const p of pages) {
      if (p.src === 'blank') {
        const blank = out.addPage([firstSize.width, firstSize.height]);
        if (p.rotate) blank.setRotation(degrees(p.rotate));
      } else {
        const page = copied[ci++]!;
        if (p.rotate) page.setRotation(degrees((page.getRotation().angle + p.rotate) % 360));
        out.addPage(page);
      }
    }
    const saved = await out.save(SAVE_OPTS);
    return transfer(toBuffer(saved), [toBuffer(saved)]);
  },

  async rotate(bytes, degreesCw, pages) {
    const doc = await load(bytes);
    const all = doc.getPages();
    for (const n of pageList(pages, all.length)) {
      const page = all[n - 1]!;
      page.setRotation(degrees((page.getRotation().angle + degreesCw) % 360));
    }
    const saved = await doc.save(SAVE_OPTS);
    return transfer(toBuffer(saved), [toBuffer(saved)]);
  },

  async pageNumbers(bytes, opts) {
    const doc = await load(bytes);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const all = doc.getPages();
    const total = all.length;
    const c = parseHexColor(opts.color, { r: 0, g: 0, b: 0 });
    const color = rgb(c.r / 255, c.g / 255, c.b / 255);
    const targets = pageList(opts.pages, total);
    targets.forEach((n, i) => {
      const page = all[n - 1]!;
      const text = opts.format.replace('{n}', String(opts.start + i)).replace('{total}', String(opts.start + targets.length - 1)).replace('{pages}', String(total));
      const { width, height } = page.getSize();
      const tw = font.widthOfTextAtSize(text, opts.fontSize);
      const x = opts.position.endsWith('left') ? opts.margin : opts.position.endsWith('right') ? width - opts.margin - tw : (width - tw) / 2;
      const y = opts.position.startsWith('top') ? height - opts.margin - opts.fontSize : opts.margin;
      // Respect existing page rotation by drawing in the rotated frame.
      const rot = ((page.getRotation().angle % 360) + 360) % 360;
      if (rot === 0) page.drawText(text, { x, y, size: opts.fontSize, font, color });
      else page.drawText(text, { ...rotatedPoint(rot, x, y, width, height, tw, opts.fontSize), size: opts.fontSize, font, color, rotate: degrees(rot) });
    });
    const saved = await doc.save(SAVE_OPTS);
    return transfer(toBuffer(saved), [toBuffer(saved)]);
  },

  async watermark(bytes, opts) {
    const doc = await load(bytes);
    const all = doc.getPages();
    const c = parseHexColor(opts.color, { r: 128, g: 128, b: 128 });
    const color = rgb(c.r / 255, c.g / 255, c.b / 255);
    const font = opts.kind === 'text' ? await doc.embedFont(StandardFonts.HelveticaBold) : undefined;
    let image: PDFImage | undefined;
    if (opts.kind === 'image' && opts.image) {
      image = opts.image.kind === 'png' ? await doc.embedPng(opts.image.bytes) : await doc.embedJpg(opts.image.bytes);
    }
    for (const n of pageList(opts.pages, all.length)) {
      const page = all[n - 1]!;
      const { width, height } = page.getSize();
      const placements = watermarkPlacements(opts.position, width, height);
      for (const pl of placements) {
        if (font) {
          const tw = font.widthOfTextAtSize(opts.text, opts.fontSize);
          const angle = opts.position === 'diagonal' ? 45 : opts.rotation;
          page.drawText(opts.text, {
            x: pl.x - (tw / 2) * Math.cos((angle * Math.PI) / 180) + (opts.fontSize / 2) * Math.sin((angle * Math.PI) / 180),
            y: pl.y - (tw / 2) * Math.sin((angle * Math.PI) / 180) - (opts.fontSize / 2) * Math.cos((angle * Math.PI) / 180),
            size: opts.fontSize,
            font,
            color,
            opacity: opts.opacity,
            rotate: degrees(angle),
          });
        } else if (image) {
          const w = width * Math.max(0.05, Math.min(1, opts.imageScale));
          const h = (image.height / image.width) * w;
          page.drawImage(image, { x: pl.x - w / 2, y: pl.y - h / 2, width: w, height: h, opacity: opts.opacity, rotate: degrees(opts.rotation) });
        }
      }
    }
    const saved = await doc.save(SAVE_OPTS);
    return transfer(toBuffer(saved), [toBuffer(saved)]);
  },

  async setMetadata(bytes, meta, flatten) {
    const doc = await load(bytes);
    if (meta.title != null) doc.setTitle(meta.title);
    if (meta.author != null) doc.setAuthor(meta.author);
    if (meta.subject != null) doc.setSubject(meta.subject);
    if (meta.keywords != null) doc.setKeywords(meta.keywords.split(/[,;]\s*/).filter(Boolean));
    if (meta.creator != null) doc.setCreator(meta.creator);
    if (meta.producer != null) doc.setProducer(meta.producer);
    if (meta.creationDate) {
      const d = new Date(meta.creationDate);
      if (!Number.isNaN(d.getTime())) doc.setCreationDate(d);
    }
    doc.setModificationDate(new Date());
    if (flatten) {
      try {
        doc.getForm().flatten();
      } catch {
        /* no form */
      }
    }
    const saved = await doc.save({ ...SAVE_OPTS, updateFieldAppearances: flatten });
    return transfer(toBuffer(saved), [toBuffer(saved)]);
  },

  async compress(bytes, preset, onProgress) {
    const doc = await load(bytes);
    const p = PRESETS[preset];
    const streams = imageStreams(doc);
    let processed = 0;
    let skipped = 0;
    const encode = await codecs.jpegEncode();
    for (let i = 0; i < streams.length; i++) {
      const info = streams[i]!;
      onProgress(Math.round((i / Math.max(1, streams.length)) * 90));
      if (info.hasMask || info.width * info.height < p.minPixels || info.colorSpace === 'array' || info.colorSpace === 'DeviceCMYK') {
        skipped++;
        continue;
      }
      const raw = await decodeImageStream(info);
      if (!raw) {
        skipped++;
        continue;
      }
      const scale = Math.min(1, p.maxDim / Math.max(raw.width, raw.height));
      const resized = scale < 1 ? await resample(raw, Math.round(raw.width * scale), Math.round(raw.height * scale)) : raw;
      const jpeg = new Uint8Array(await encode(new ImageData(resized.data as Uint8ClampedArray<ArrayBuffer>, resized.width, resized.height), { quality: p.quality, progressive: false, optimize_coding: true }));
      if (jpeg.length >= info.stream.contents.length * 0.95) {
        skipped++;
        continue;
      }
      // Replace the stream in place: new contents and dictionary entries.
      const dict = info.stream.dict;
      dict.set(PDFName.of('Width'), PDFNumber.of(resized.width));
      dict.set(PDFName.of('Height'), PDFNumber.of(resized.height));
      dict.set(PDFName.of('Filter'), PDFName.of('DCTDecode'));
      dict.set(PDFName.of('ColorSpace'), PDFName.of('DeviceRGB'));
      dict.set(PDFName.of('BitsPerComponent'), PDFNumber.of(8));
      dict.delete(PDFName.of('DecodeParms'));
      dict.delete(PDFName.of('Decode'));
      dict.delete(PDFName.of('Interpolate'));
      dict.set(PDFName.of('Length'), PDFNumber.of(jpeg.length));
      doc.context.assign(info.ref, PDFRawStream.of(dict, jpeg));
      processed++;
    }
    // Re-deflate uncompressed content streams and use object streams.
    for (const [, obj] of doc.context.enumerateIndirectObjects()) {
      if (obj instanceof PDFRawStream && !obj.dict.has(PDFName.of('Filter')) && obj.dict.get(PDFName.of('Subtype')) !== PDFName.of('Image')) {
        const deflated = zlibSync(obj.contents, { level: 9 });
        if (deflated.length < obj.contents.length) {
          obj.dict.set(PDFName.of('Filter'), PDFName.of('FlateDecode'));
          obj.dict.set(PDFName.of('Length'), PDFNumber.of(deflated.length));
          (obj as unknown as { contents: Uint8Array }).contents = deflated;
        }
      }
    }
    const saved = await doc.save(SAVE_OPTS);
    onProgress(100);
    const out = toBuffer(saved);
    return transfer({ bytes: out, originalSize: bytes.byteLength, imagesProcessed: processed, imagesSkipped: skipped }, [out]);
  },

  async extractImages(bytes, onProgress) {
    const doc = await load(bytes);
    const streams = imageStreams(doc);
    const out: ExtractedImage[] = [];
    for (let i = 0; i < streams.length; i++) {
      const info = streams[i]!;
      if (info.filter === 'DCTDecode') {
        out.push({ bytes: toBuffer(info.stream.contents), mime: 'image/jpeg', ext: 'jpg', width: info.width, height: info.height });
      } else {
        const raw = await decodeImageStream(info);
        if (raw) {
          const encode = await codecs.pngEncode();
          const png = await encode(new ImageData(raw.data as Uint8ClampedArray<ArrayBuffer>, raw.width, raw.height) as unknown as Parameters<typeof encode>[0]);
          out.push({ bytes: png, mime: 'image/png', ext: 'png', width: raw.width, height: raw.height });
        }
      }
      onProgress(Math.round(((i + 1) / Math.max(1, streams.length)) * 100));
    }
    return transfer(out, out.map((o) => o.bytes));
  },

  async imagesToPdf(images, opts, onProgress) {
    const doc = await PDFDocument.create();
    if (opts.title) doc.setTitle(opts.title);
    doc.setProducer('PixelFit');
    doc.setCreator('PixelFit');
    const perPage = Math.max(1, opts.perPage);
    for (let i = 0; i < images.length; i += perPage) {
      const batch = images.slice(i, i + perPage);
      const first = batch[0]!;
      const pageBox = resolvePage(opts.pageSize, opts.orientation, first.width, first.height, opts.dpi);
      const page = doc.addPage([pageBox.width, pageBox.height]);
      const margin = opts.pageSize === 'fit' ? 0 : opts.margin;
      const contentW = pageBox.width - margin * 2;
      const contentH = pageBox.height - margin * 2;
      const cells = perPage === 1 ? [{ x: 0, y: 0, width: contentW, height: contentH }] : gridCells(perPage, contentW, contentH, margin / 2);
      for (let j = 0; j < batch.length; j++) {
        const im = batch[j]!;
        const cell = cells[j] ?? cells[cells.length - 1]!;
        const embedded = im.kind === 'jpeg' ? await doc.embedJpg(im.bytes) : await doc.embedPng(im.bytes);
        const box = fitBox(im.width, im.height, cell.width, cell.height, opts.fit);
        // PDF origin is bottom-left; cells are top-down.
        const cx = margin + cell.x + (cell.width - box.width) / 2;
        const cy = pageBox.height - margin - cell.y - cell.height + (cell.height - box.height) / 2;
        if (opts.fit === 'cover') {
          const clipX = margin + cell.x;
          const clipY = pageBox.height - margin - cell.y - cell.height;
          page.pushOperators(pushGraphicsState(), moveTo(clipX, clipY), lineTo(clipX + cell.width, clipY), lineTo(clipX + cell.width, clipY + cell.height), lineTo(clipX, clipY + cell.height), closePath(), clip(), endPath());
          page.drawImage(embedded, { x: cx, y: cy, width: box.width, height: box.height });
          page.pushOperators(popGraphicsState());
        } else {
          page.drawImage(embedded, { x: cx, y: cy, width: box.width, height: box.height });
        }
      }
      onProgress(Math.round(((i + batch.length) / images.length) * 90));
    }
    const saved = await doc.save(SAVE_OPTS);
    onProgress(100);
    return transfer(toBuffer(saved), [toBuffer(saved)]);
  },

  async protect(bytes, opts) {
    const args = ['--encrypt', opts.userPassword, opts.ownerPassword || opts.userPassword, '256'];
    args.push(`--print=${opts.allowPrint ? 'full' : 'none'}`);
    args.push(`--modify=${opts.allowModify ? 'all' : 'none'}`);
    args.push(`--extract=${opts.allowCopy ? 'y' : 'n'}`);
    args.push(`--annotate=${opts.allowAnnotate ? 'y' : 'n'}`);
    args.push('--');
    const out = await runQpdf(bytes, args);
    return transfer(out, [out]);
  },

  async stampImage(bytes, image, placements) {
    const doc = await load(bytes);
    const img = image.kind === 'png' ? await doc.embedPng(image.bytes) : await doc.embedJpg(image.bytes);
    const pages = doc.getPages();
    for (const pl of placements) {
      const page = pages[pl.page - 1];
      if (!page) continue;
      // Placements are relative to the page as displayed (after /Rotate).
      const vis = visualSize(page);
      const w = pl.width * vis.width;
      const h = (img.height / img.width) * w;
      const vx = pl.x * vis.width;
      const vyTop = pl.y * vis.height;
      const { width: pw, height: ph } = page.getSize();
      const { x, y, rotate } = displayBoxToUser(vis.rotation, pw, ph, vx, vyTop, h);
      page.drawImage(img, { x, y, width: w, height: h, rotate: degrees(rotate) });
    }
    const saved = await doc.save(SAVE_OPTS);
    return transfer(toBuffer(saved), [toBuffer(saved)]);
  },

  async formFields(bytes) {
    const doc = await load(bytes);
    let fields;
    try {
      fields = doc.getForm().getFields();
    } catch {
      return [];
    }
    const out: FormField[] = [];
    for (const f of fields) {
      const name = f.getName();
      const readOnly = f.isReadOnly();
      if (f instanceof PDFTextField) {
        let value = '';
        try {
          value = f.getText() ?? '';
        } catch {
          value = '';
        }
        out.push({ name, type: 'text', value, multiline: f.isMultiline(), maxLength: f.getMaxLength(), readOnly });
      } else if (f instanceof PDFCheckBox) {
        out.push({ name, type: 'checkbox', value: f.isChecked(), readOnly });
      } else if (f instanceof PDFRadioGroup) {
        out.push({ name, type: 'radio', value: f.getSelected() ?? '', options: f.getOptions(), readOnly });
      } else if (f instanceof PDFDropdown) {
        out.push({ name, type: 'dropdown', value: f.getSelected()[0] ?? '', options: f.getOptions(), readOnly });
      } else if (f instanceof PDFOptionList) {
        out.push({ name, type: 'optionlist', value: f.getSelected(), options: f.getOptions(), readOnly });
      } else if (f instanceof PDFButton || f instanceof PDFSignature) {
        continue;
      }
    }
    return out;
  },

  async fillForm(bytes, values, flatten) {
    const doc = await load(bytes);
    const form = doc.getForm();
    for (const [name, value] of Object.entries(values)) {
      let field;
      try {
        field = form.getField(name);
      } catch {
        continue;
      }
      if (field.isReadOnly()) continue;
      try {
        if (field instanceof PDFTextField) field.setText(String(value ?? ''));
        else if (field instanceof PDFCheckBox) (value ? field.check() : field.uncheck());
        else if (field instanceof PDFRadioGroup) (value ? field.select(String(value)) : field.clear());
        else if (field instanceof PDFDropdown) (value ? field.select(String(value)) : field.clear());
        else if (field instanceof PDFOptionList) {
          const list = Array.isArray(value) ? value.map(String) : [];
          if (list.length) field.select(list);
          else field.clear();
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/WinAnsi|cannot encode/i.test(msg)) throw new Error(`"${name}": the built-in PDF font cannot show some characters you typed (non-Latin script). Use Latin characters for this field.`);
        throw new Error(`"${name}": ${msg}`);
      }
    }
    try {
      if (flatten) form.flatten({ updateFieldAppearances: true });
      else form.updateFieldAppearances();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/WinAnsi|cannot encode/i.test(msg)) throw new Error('The built-in PDF font cannot show some characters you typed (non-Latin script). Use Latin characters.');
      throw err;
    }
    const saved = await doc.save(SAVE_OPTS);
    return transfer(toBuffer(saved), [toBuffer(saved)]);
  },

  async checkText(items) {
    const { canEncode } = await import('./apply-edits');
    return items.map((i) => canEncode(i.text, i.font));
  },

  async editPdf(bytes, request) {
    const { applyEdits } = await import('./apply-edits');
    const doc = await load(bytes);
    const counts = await applyEdits(doc, request);
    const out = toBuffer(await doc.save(SAVE_OPTS));
    return transfer({ bytes: out, ...counts }, [out]);
  },

  async unlock(bytes, password) {
    const out = await runQpdf(bytes, [`--password=${password}`, '--decrypt'], 'unlock');
    return transfer(out, [out]);
  },
};

function watermarkPlacements(position: WatermarkOptions['position'], width: number, height: number): { x: number; y: number }[] {
  const m = Math.min(width, height) * 0.08;
  switch (position) {
    case 'top-left':
      return [{ x: m + width * 0.15, y: height - m - 20 }];
    case 'top-right':
      return [{ x: width - m - width * 0.15, y: height - m - 20 }];
    case 'bottom-left':
      return [{ x: m + width * 0.15, y: m + 10 }];
    case 'bottom-right':
      return [{ x: width - m - width * 0.15, y: m + 10 }];
    case 'tile': {
      const out: { x: number; y: number }[] = [];
      const stepX = width / 3;
      const stepY = height / 4;
      for (let y = stepY / 2; y < height; y += stepY) for (let x = stepX / 2; x < width; x += stepX) out.push({ x, y });
      return out;
    }
    default:
      return [{ x: width / 2, y: height / 2 }];
  }
}

/** Map a point in the "visual" frame to the unrotated page frame for rotated pages. */
function rotatedPoint(rot: number, x: number, y: number, width: number, height: number, tw: number, size: number): { x: number; y: number } {
  // width/height are the unrotated page box. We computed x,y assuming an
  // unrotated page of the same box; transform so the text appears upright.
  void tw;
  void size;
  switch (rot) {
    case 90:
      return { x: width - y, y: x };
    case 180:
      return { x: width - x, y: height - y };
    case 270:
      return { x: y, y: height - x };
    default:
      return { x, y };
  }
}

expose(api);
