/**
 * PowerPoint (.pptx) → PDF, basic: slide pictures and text boxes are read
 * from the OOXML with JSZip and laid out one slide per page with pdf-lib.
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';
import { OfficeFileError, type ConvertProgress, type ConvertResult } from './types';

export const EMU_PER_PT = 12700;
export const emuToPt = (emu: number) => emu / EMU_PER_PT;

export interface SlideText {
  x: number;
  y: number;
  w: number;
  h: number;
  paragraphs: { text: string; size: number; bold: boolean; align: 'l' | 'ctr' | 'r' }[];
}
export interface SlidePicture {
  x: number;
  y: number;
  w: number;
  h: number;
  path: string;
}
export interface ParsedSlide {
  texts: SlideText[];
  pictures: SlidePicture[];
}
export interface ParsedDeck {
  width: number;
  height: number;
  slides: ParsedSlide[];
}

const NS = {
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  p: 'http://schemas.openxmlformats.org/presentationml/2006/main',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  rel: 'http://schemas.openxmlformats.org/package/2006/relationships',
};

function parseXml(text: string): Document {
  return new DOMParser().parseFromString(text, 'application/xml');
}

/** Local (prefix-less) tag name; works with DOMs that expose "a:p" as nodeName only. */
function local(el: Element): string {
  const ln = el.localName;
  if (ln && !ln.includes(':')) return ln;
  return el.nodeName.split(':').pop() ?? el.nodeName;
}

function descendants(el: Element | Document, name: string): Element[] {
  return Array.from(el.getElementsByTagName('*')).filter((e) => local(e) === name);
}

function first(el: Element | Document, _ns: string, name: string): Element | undefined {
  return descendants(el, name)[0];
}

function attr(el: Element, ns: string, prefixed: string): string | null {
  return el.getAttributeNS(ns, prefixed.split(':').pop()!) ?? el.getAttribute(prefixed);
}

function xfrm(sp: Element): { x: number; y: number; w: number; h: number } | undefined {
  const x = first(sp, NS.a, 'xfrm');
  if (!x) return undefined;
  const off = first(x, NS.a, 'off');
  const ext = first(x, NS.a, 'ext');
  if (!off || !ext) return undefined;
  return {
    x: emuToPt(Number(off.getAttribute('x'))),
    y: emuToPt(Number(off.getAttribute('y'))),
    w: emuToPt(Number(ext.getAttribute('cx'))),
    h: emuToPt(Number(ext.getAttribute('cy'))),
  };
}

/** Parse slide XML into positioned text boxes and pictures (pure; exported for tests). */
export function parseSlideXml(slideXml: string, rels: Record<string, string>, slideW: number, slideH: number): ParsedSlide {
  const doc = parseXml(slideXml);
  const texts: SlideText[] = [];
  const pictures: SlidePicture[] = [];
  let fallbackY = slideH * 0.1;
  for (const sp of descendants(doc, 'sp')) {
    const body = first(sp, NS.p, 'txBody');
    if (!body) continue;
    const paragraphs: SlideText['paragraphs'] = [];
    for (const p of descendants(body, 'p')) {
      let text = '';
      let size = 18;
      let bold = false;
      for (const r of Array.from(p.children)) {
        const name = local(r);
        if (name === 'r' || name === 'fld') {
          const t = first(r, NS.a, 't');
          text += t?.textContent ?? '';
          const rPr = first(r, NS.a, 'rPr');
          const sz = rPr?.getAttribute('sz');
          if (sz) size = Number(sz) / 100;
          if (rPr?.getAttribute('b') === '1') bold = true;
        } else if (r.localName === 'br') text += '\n';
      }
      const pPr = first(p, NS.a, 'pPr');
      const algn = (pPr?.getAttribute('algn') as 'l' | 'ctr' | 'r' | null) ?? 'l';
      if (text.trim()) paragraphs.push({ text, size, bold, align: algn });
    }
    if (!paragraphs.length) continue;
    const box = xfrm(sp) ?? { x: slideW * 0.08, y: fallbackY, w: slideW * 0.84, h: slideH * 0.2 };
    if (!xfrm(sp)) fallbackY += slideH * 0.22;
    texts.push({ ...box, paragraphs });
  }
  for (const pic of descendants(doc, 'pic')) {
    const blip = first(pic, NS.a, 'blip');
    const id = blip ? attr(blip, NS.r, 'r:embed') : null;
    const path = id ? rels[id] : undefined;
    const box = xfrm(pic);
    if (path && box) pictures.push({ ...box, path });
  }
  return { texts, pictures };
}

export function parseRels(relsXml: string, baseDir: string): Record<string, string> {
  const doc = parseXml(relsXml);
  const out: Record<string, string> = {};
  for (const rel of descendants(doc, 'Relationship')) {
    const id = rel.getAttribute('Id');
    const target = rel.getAttribute('Target');
    if (!id || !target) continue;
    out[id] = resolvePath(baseDir, target);
  }
  return out;
}

export function resolvePath(baseDir: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = baseDir.split('/').filter(Boolean);
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

export async function parsePptx(file: File): Promise<{ deck: ParsedDeck; zip: import('jszip') }> {
  const { default: JSZip } = await import('jszip');
  let zip: import('jszip');
  try {
    zip = await JSZip.loadAsync(await file.arrayBuffer());
  } catch {
    throw new OfficeFileError('The presentation could not be read. It may be corrupted.', 'corrupted');
  }
  const presXml = await zip.file('ppt/presentation.xml')?.async('string');
  if (!presXml) throw new OfficeFileError('Not a PowerPoint (.pptx) file.', 'unsupported');
  const pres = parseXml(presXml);
  const sz = first(pres, NS.p, 'sldSz');
  const width = emuToPt(Number(sz?.getAttribute('cx') ?? 9144000));
  const height = emuToPt(Number(sz?.getAttribute('cy') ?? 6858000));
  const presRels = parseRels((await zip.file('ppt/_rels/presentation.xml.rels')?.async('string')) ?? '', 'ppt');
  const ids = descendants(pres, 'sldId').map((e) => attr(e, NS.r, 'r:id')).filter((x): x is string => !!x);
  const slidePaths = ids.map((id) => presRels[id]).filter((p): p is string => !!p);
  if (!slidePaths.length) throw new OfficeFileError('The presentation has no slides.', 'empty');
  const slides: ParsedSlide[] = [];
  for (const path of slidePaths) {
    const xml = (await zip.file(path)?.async('string')) ?? '';
    const dir = path.slice(0, path.lastIndexOf('/'));
    const relsPath = `${dir}/_rels/${path.slice(path.lastIndexOf('/') + 1)}.rels`;
    const rels = parseRels((await zip.file(relsPath)?.async('string')) ?? '', dir);
    slides.push(parseSlideXml(xml, rels, width, height));
  }
  return { deck: { width, height, slides }, zip };
}

/** Keep only characters Helvetica (WinAnsi) can encode. */
function winAnsiSafe(text: string): string {
  return text.replace(/[^\u0000-ÿŒœŠšŸŽžƒˆ˜–—‘-„†-•…‰‹›€™]/g, '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '');
}

function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const raw of text.split('\n')) {
    const words = raw.split(/\s+/).filter(Boolean);
    let line = '';
    for (const w of words) {
      const candidate = line ? `${line} ${w}` : w;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth || !line) line = candidate;
      else {
        lines.push(line);
        line = w;
      }
    }
    lines.push(line);
  }
  return lines;
}

export async function pptxToPdf(file: File, onProgress: ConvertProgress, imageToJpeg: (blob: Blob, name: string) => Promise<ArrayBuffer>, signal?: AbortSignal): Promise<ConvertResult> {
  onProgress(5, 'parse');
  const { deck, zip } = await parsePptx(file);
  const pdf = await PDFDocument.create();
  pdf.setProducer('PixelFit');
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const imageCache = new Map<string, Awaited<ReturnType<typeof pdf.embedJpg>> | null>();

  for (let i = 0; i < deck.slides.length; i++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const slide = deck.slides[i]!;
    const page = pdf.addPage([deck.width, deck.height]);
    for (const pic of slide.pictures) {
      let img = imageCache.get(pic.path);
      if (img === undefined) {
        img = null;
        const entry = zip.file(pic.path);
        if (entry) {
          const bytes = await entry.async('uint8array');
          const lower = pic.path.toLowerCase();
          try {
            if (lower.endsWith('.png')) img = await pdf.embedPng(bytes);
            else if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) img = await pdf.embedJpg(bytes);
            else if (/\.(gif|bmp|tiff?|webp|heic)$/.test(lower)) img = await pdf.embedJpg(await imageToJpeg(new Blob([bytes as unknown as BlobPart]), pic.path));
          } catch {
            img = null;
          }
        }
        imageCache.set(pic.path, img);
      }
      if (img) page.drawImage(img, { x: pic.x, y: deck.height - pic.y - pic.h, width: pic.w, height: pic.h });
    }
    for (const box of slide.texts) {
      let cursorY = deck.height - box.y;
      for (const para of box.paragraphs) {
        const font = para.bold ? bold : regular;
        const size = Math.max(6, Math.min(96, para.size));
        const lineH = size * 1.2;
        const lines = wrap(winAnsiSafe(para.text), font, size, Math.max(10, box.w - 8));
        for (const line of lines) {
          cursorY -= lineH;
          if (cursorY < -lineH) break;
          const tw = font.widthOfTextAtSize(line, size);
          const x = para.align === 'ctr' ? box.x + (box.w - tw) / 2 : para.align === 'r' ? box.x + box.w - tw - 4 : box.x + 4;
          page.drawText(line, { x, y: cursorY + size * 0.25, size, font, color: rgb(0.1, 0.1, 0.1) });
        }
        cursorY -= size * 0.3;
      }
    }
    onProgress(10 + Math.round(((i + 1) / deck.slides.length) * 85), 'slides');
  }
  const blob = new Blob([(await pdf.save({ useObjectStreams: true })) as unknown as BlobPart], { type: 'application/pdf' });
  onProgress(100);
  return { blob, ext: 'pdf', pages: deck.slides.length, note: `${deck.slides.length} slide${deck.slides.length === 1 ? '' : 's'} (beta – simple layouts)` };
}
