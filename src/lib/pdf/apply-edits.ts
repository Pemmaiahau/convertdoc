/**
 * Write Edit PDF operations into a document: first delete replaced text from
 * the page content, then draw the new text, shapes and images on top.
 */
import fontkit from '@pdf-lib/fontkit';
import {
  BlendMode,
  LineCapStyle,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFStream,
  StandardFonts,
  concatTransformationMatrix,
  decodePDFRawStream,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib';
import { parseHexColor } from '../image/raw';
import { removeText, type FontMetrics, type UserRect } from './content-text';
import { BASELINE, LINE_HEIGHT, type EditOp, type EditRect, type EditRequest, type FontSource, type TextRemoval } from './edit-types';
import { toSfnt } from './woff';

type Matrix = [number, number, number, number, number, number];

/**
 * Matrix from "display" coordinates (origin bottom-left of the page as shown,
 * y up, in points) to user space, plus the displayed height.
 */
export function displayTransform(page: PDFPage): { matrix: Matrix; height: number } {
  const { x, y, width: w, height: h } = page.getCropBox();
  const rotation = ((page.getRotation().angle % 360) + 360) % 360;
  switch (rotation) {
    case 90:
      return { matrix: [0, 1, -1, 0, x + w, y], height: w };
    case 180:
      return { matrix: [-1, 0, 0, -1, x + w, y + h], height: h };
    case 270:
      return { matrix: [0, -1, 1, 0, x, y + h], height: w };
    default:
      return { matrix: [1, 0, 0, 1, x, y], height: h };
  }
}

function toUserRect(page: PDFPage, r: EditRect): UserRect {
  const { matrix: m, height } = displayTransform(page);
  const point = (dx: number, dy: number) => {
    const Y = height - dy;
    return [m[0] * dx + m[2] * Y + m[4], m[1] * dx + m[3] * Y + m[5]] as const;
  };
  const a = point(r.x, r.y);
  const b = point(r.x + r.width, r.y + r.height);
  return { x0: Math.min(a[0], b[0]), y0: Math.min(a[1], b[1]), x1: Math.max(a[0], b[0]), y1: Math.max(a[1], b[1]) };
}

/* ------------------------------------------------------------------ */
/* Existing fonts: widths of the glyphs already on the page            */
/* ------------------------------------------------------------------ */

const num = (v: unknown, fallback: number) => (v instanceof PDFNumber ? v.asNumber() : fallback);

function cidMetrics(font: PDFDict): FontMetrics {
  const descendants = font.lookupMaybe(PDFName.of('DescendantFonts'), PDFArray);
  const cid = descendants?.lookupMaybe(0, PDFDict);
  const dw = num(cid?.lookup(PDFName.of('DW')), 1000);
  const widths = new Map<number, number>();
  const w = cid?.lookupMaybe(PDFName.of('W'), PDFArray);
  if (w) {
    for (let i = 0; i < w.size(); ) {
      const first = num(w.lookup(i), 0);
      const second = w.lookup(i + 1);
      if (second instanceof PDFArray) {
        for (let k = 0; k < second.size(); k++) widths.set(first + k, num(second.lookup(k), dw));
        i += 2;
      } else {
        const last = num(second, first);
        const value = num(w.lookup(i + 2), dw);
        for (let c = first; c <= last && c - first < 65536; c++) widths.set(c, value);
        i += 3;
      }
    }
  }
  return { bytes: 2, width: (code) => widths.get(code) ?? dw };
}

async function standardWidths(baseFont: string): Promise<(code: number) => number> {
  const name = baseFont.replace(/^[A-Z]{6}\+/, '');
  if (/courier/i.test(name)) return () => 600;
  const bold = /bold/i.test(name);
  const italic = /italic|oblique/i.test(name);
  const family = /times/i.test(name) ? (bold ? (italic ? 'TimesRomanBoldItalic' : 'TimesRomanBold') : italic ? 'TimesRomanItalic' : 'TimesRoman') : bold ? (italic ? 'HelveticaBoldOblique' : 'HelveticaBold') : italic ? 'HelveticaOblique' : 'Helvetica';
  const scratch = await PDFDocument.create();
  const font = await scratch.embedFont(StandardFonts[family]);
  const table = Array.from({ length: 256 }, (_, code) => {
    try {
      return font.widthOfTextAtSize(String.fromCharCode(code), 1000);
    } catch {
      return 500;
    }
  });
  return (code) => table[code] ?? 500;
}

async function fontMetrics(font: PDFDict): Promise<FontMetrics> {
  const subtype = font.get(PDFName.of('Subtype'));
  if (subtype === PDFName.of('Type0')) return cidMetrics(font);
  const widths = font.lookupMaybe(PDFName.of('Widths'), PDFArray);
  if (widths) {
    const first = num(font.lookup(PDFName.of('FirstChar')), 0);
    const descriptor = font.lookupMaybe(PDFName.of('FontDescriptor'), PDFDict);
    const missing = num(descriptor?.lookup(PDFName.of('MissingWidth')), 0);
    // Type 3 widths are in glyph space; FontMatrix maps them to text space.
    const matrix = subtype === PDFName.of('Type3') ? font.lookupMaybe(PDFName.of('FontMatrix'), PDFArray) : undefined;
    const scale = matrix ? num(matrix.lookup(0), 0.001) * 1000 : 1;
    return { bytes: 1, width: (code) => (code >= first && code - first < widths.size() ? num(widths.lookup(code - first), missing) : missing) * scale };
  }
  const base = font.get(PDFName.of('BaseFont'));
  return { bytes: 1, width: await standardWidths(base instanceof PDFName ? base.decodeText() : 'Helvetica') };
}

async function pageFonts(page: PDFPage): Promise<Map<string, FontMetrics>> {
  const out = new Map<string, FontMetrics>();
  const fonts = page.node.Resources()?.lookupMaybe(PDFName.of('Font'), PDFDict);
  if (!fonts) return out;
  for (const [key] of fonts.entries()) {
    const dict = fonts.lookupMaybe(key, PDFDict);
    if (dict) out.set(key.decodeText(), await fontMetrics(dict));
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Text removal                                                        */
/* ------------------------------------------------------------------ */

/** Decoded page content, or undefined if a filter cannot be decoded. */
function pageContent(doc: PDFDocument, page: PDFPage): { data: Uint8Array; refs: PDFRef[] } | undefined {
  const raw = page.node.get(PDFName.of('Contents'));
  if (!raw) return undefined;
  const resolved = doc.context.lookup(raw);
  const entries = resolved instanceof PDFArray ? resolved.asArray() : [raw];
  const refs = entries.filter((e): e is PDFRef => e instanceof PDFRef);
  if (raw instanceof PDFRef && resolved instanceof PDFArray) refs.push(raw);
  const parts: Uint8Array[] = [];
  try {
    for (const entry of entries) {
      const stream = doc.context.lookup(entry);
      if (!(stream instanceof PDFRawStream)) return undefined;
      parts.push(decodePDFRawStream(stream).decode(), new Uint8Array([10]));
    }
  } catch {
    return undefined;
  }
  const data = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) {
    data.set(p, at);
    at += p.length;
  }
  return { data, refs };
}

function usedByOtherPage(doc: PDFDocument, page: PDFPage, ref: PDFRef): boolean {
  return doc.getPages().some((other) => {
    if (other === page) return false;
    const raw = other.node.get(PDFName.of('Contents'));
    if (raw === ref) return true;
    const resolved = raw ? doc.context.lookup(raw) : undefined;
    return resolved instanceof PDFArray && resolved.asArray().includes(ref);
  });
}

/** Returns, for each removal, whether any characters were deleted. */
async function removeFromPages(doc: PDFDocument, removals: TextRemoval[]): Promise<boolean[]> {
  const done = removals.map(() => false);
  const pages = doc.getPages();
  for (const pageNumber of new Set(removals.map((r) => r.page))) {
    const page = pages[pageNumber - 1];
    if (!page) continue;
    const content = pageContent(doc, page);
    if (!content) continue;
    const indexes = removals.map((r, i) => (r.page === pageNumber ? i : -1)).filter((i) => i >= 0);
    const fonts = await pageFonts(page);
    const result = removeText(
      content.data,
      indexes.map((i) => toUserRect(page, removals[i]!.rect)),
      (name) => fonts.get(name),
    );
    if (!result.hits.some(Boolean)) continue;
    result.hits.forEach((count, k) => (done[indexes[k]!] = count > 0));
    const stream: PDFStream = doc.context.flateStream(result.data);
    page.node.set(PDFName.of('Contents'), doc.context.register(stream));
    // Drop the old streams so the removed text is not left in the file.
    for (const ref of content.refs) if (!usedByOtherPage(doc, page, ref)) doc.context.delete(ref);
  }
  return done;
}

/* ------------------------------------------------------------------ */
/* Drawing                                                             */
/* ------------------------------------------------------------------ */

const color = (hex: string) => {
  const c = parseHexColor(hex, { r: 0, g: 0, b: 0 });
  return rgb(c.r / 255, c.g / 255, c.b / 255);
};

export async function applyEdits(doc: PDFDocument, request: EditRequest): Promise<{ removed: number; covered: number }> {
  const done = await removeFromPages(doc, request.removals);

  doc.registerFontkit(fontkit);
  const fontCache = new Map<string, Promise<PDFFont>>();
  const getFont = (source: FontSource) => {
    const key = source.kind === 'standard' ? `s:${source.name}` : `e:${source.id}`;
    let font = fontCache.get(key);
    if (!font) {
      if (source.kind === 'standard') font = doc.embedFont(source.name as StandardFonts);
      else {
        const bytes = request.fonts[source.id];
        if (!bytes) throw new Error('A font used in the document is missing. Choose the font again.');
        // No subsetting: fontkit's subsetter corrupts some fonts.
        font = doc.embedFont(toSfnt(bytes), { subset: false });
      }
      fontCache.set(key, font);
    }
    return font;
  };

  const pages = doc.getPages();
  const covers: EditOp[] = request.removals.filter((_, i) => !done[i]).map((r) => ({ type: 'fill', page: r.page, color: r.background, ...r.rect }));

  for (const pageNumber of new Set([...covers, ...request.ops].map((o) => o.page))) {
    const page = pages[pageNumber - 1];
    if (!page) continue;
    const { matrix, height } = displayTransform(page);
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...matrix));
    for (const op of [...covers, ...request.ops]) {
      if (op.page !== pageNumber) continue;
      if (op.type === 'text') {
        const font = await getFont(op.font);
        op.lines.forEach((line, i) => {
          if (!line) return;
          page.drawText(line, { x: op.x, y: height - (op.y + op.size * (BASELINE + i * LINE_HEIGHT)), size: op.size, font, color: color(op.color) });
        });
        continue;
      }
      const box = { x: op.x, y: height - op.y - op.height, width: op.width, height: op.height };
      if (op.type === 'fill') {
        page.drawRectangle({ ...box, color: color(op.color), blendMode: op.multiply ? BlendMode.Multiply : BlendMode.Normal });
      } else if (op.type === 'image') {
        const image = op.kind === 'png' ? await doc.embedPng(op.bytes) : await doc.embedJpg(op.bytes);
        page.drawImage(image, box);
      } else {
        const at = (px: number, py: number) => ({ x: box.x + px * box.width, y: box.y + py * box.height });
        const segments =
          op.type === 'check'
            ? [
                [at(0.1, 0.5), at(0.4, 0.18)],
                [at(0.4, 0.18), at(0.9, 0.82)],
              ]
            : [
                [at(0.15, 0.15), at(0.85, 0.85)],
                [at(0.15, 0.85), at(0.85, 0.15)],
              ];
        const thickness = Math.min(box.width, box.height) * 0.12;
        for (const [start, end] of segments) page.drawLine({ start: start!, end: end!, thickness, color: color(op.color), lineCap: LineCapStyle.Round });
      }
    }
    page.pushOperators(popGraphicsState());
  }

  const removed = done.filter(Boolean).length;
  return { removed, covered: done.length - removed };
}

const WINANSI_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';

/** Can `text` be written with this font as real PDF text? */
export function canEncode(text: string, fontBytes: ArrayBuffer | undefined): boolean {
  const chars = [...text.replace(/[\r\n\t]/g, '')];
  // Scripts that need shaping are drawn by the browser instead.
  if (chars.some((c) => /[֐-ࣿऀ-႟ក-៿]/.test(c))) return false;
  if (!fontBytes) return chars.every((c) => (c >= ' ' && c <= '~') || (c >= ' ' && c <= 'ÿ') || WINANSI_EXTRA.includes(c));
  const font = fontkit.create(new Uint8Array(fontBytes));
  return chars.every((c) => font.hasGlyphForCodePoint(c.codePointAt(0)!));
}
