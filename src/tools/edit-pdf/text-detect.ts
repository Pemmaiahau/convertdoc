/**
 * Find the lines of text already on a page, so they can be clicked and edited.
 */
import type { PDFPageProxy } from 'pdfjs-dist';
import type { EditRect } from '@/lib/pdf/edit-types';

export interface TextLine {
  rect: EditRect;
  /** Baseline, display points from the top. */
  baseline: number;
  size: number;
  text: string;
  font: 'helvetica' | 'times' | 'courier';
  bold: boolean;
  italic: boolean;
}

export async function detectLines(page: PDFPageProxy): Promise<TextLine[]> {
  const content = await page.getTextContent();
  const viewport = page.getViewport({ scale: 1 });
  const [va, vb, vc, vd, ve, vf] = viewport.transform as [number, number, number, number, number, number];
  const pieces: TextLine[] = [];

  for (const item of content.items) {
    if (!('str' in item) || !item.str.trim()) continue;
    const [a, b, c, d, e, f] = item.transform as [number, number, number, number, number, number];
    // Direction and up vectors of the text as displayed.
    const dir = [va * a + vc * b, vb * a + vd * b] as const;
    const up = [va * c + vc * d, vb * c + vd * d] as const;
    const size = Math.hypot(up[0], up[1]);
    // Only text that reads left to right on screen can be edited in place.
    if (!size || dir[0] <= 0 || Math.abs(dir[1]) > Math.abs(dir[0]) * 0.02) continue;
    const x = va * e + vc * f + ve;
    const baseline = vb * e + vd * f + vf;

    let name = '';
    try {
      // Real font names are available once the page has been rendered.
      name = (page.commonObjs.get(item.fontName) as { name?: string })?.name ?? '';
    } catch {
      name = '';
    }
    const family = content.styles[item.fontName]?.fontFamily ?? '';
    const font = /courier|mono|consolas/i.test(name) || family === 'monospace' ? 'courier' : /times|georgia|cambria|garamond|roman|(?<!sans[- ]?)serif/i.test(name) || family === 'serif' ? 'times' : 'helvetica';

    pieces.push({
      rect: { x, y: baseline - size * 0.9, width: item.width, height: size * 1.15 },
      baseline,
      size,
      text: item.str,
      font,
      bold: /bold|black|heavy|semibold/i.test(name),
      italic: /italic|oblique/i.test(name),
    });
  }

  // Join neighbouring pieces on the same baseline into one line.
  pieces.sort((p, q) => (Math.abs(p.baseline - q.baseline) > 1 ? p.baseline - q.baseline : p.rect.x - q.rect.x));
  const lines: TextLine[] = [];
  for (const piece of pieces) {
    const last = lines[lines.length - 1];
    const gap = last ? piece.rect.x - (last.rect.x + last.rect.width) : 0;
    const joins =
      last &&
      Math.abs(last.baseline - piece.baseline) <= 1 &&
      Math.abs(last.size - piece.size) < 0.6 &&
      last.font === piece.font &&
      last.bold === piece.bold &&
      last.italic === piece.italic &&
      gap < piece.size * 0.9 &&
      gap > -piece.size;
    if (!joins) {
      lines.push({ ...piece, rect: { ...piece.rect } });
      continue;
    }
    const space = gap > piece.size * 0.15 && !last.text.endsWith(' ') && !piece.text.startsWith(' ') ? ' ' : '';
    last.text += space + piece.text;
    last.rect.width = piece.rect.x + piece.rect.width - last.rect.x;
  }
  return lines;
}

const toHex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/** Guess the background and text colours inside `rect` of a rendered page. */
export function sampleColors(canvas: HTMLCanvasElement, rect: EditRect, scale: number): { background: string; color: string } {
  const fallback = { background: '#ffffff', color: '#000000' };
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const x = Math.max(0, Math.floor(rect.x * scale));
  const y = Math.max(0, Math.floor(rect.y * scale));
  const w = Math.min(canvas.width - x, Math.ceil(rect.width * scale));
  const h = Math.min(canvas.height - y, Math.ceil(rect.height * scale));
  if (!ctx || w <= 0 || h <= 0) return fallback;
  const { data } = ctx.getImageData(x, y, w, h);
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < data.length; i += 4) {
    const key = ((data[i]! >> 4) << 8) | ((data[i + 1]! >> 4) << 4) | (data[i + 2]! >> 4);
    const bucket = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    bucket.n++;
    bucket.r += data[i]!;
    bucket.g += data[i + 1]!;
    bucket.b += data[i + 2]!;
    buckets.set(key, bucket);
  }
  const colors = [...buckets.values()].map((c) => ({ n: c.n, r: c.r / c.n, g: c.g / c.n, b: c.b / c.n }));
  const bg = colors.reduce((best, c) => (c.n > best.n ? c : best));
  const distance = (c: { r: number; g: number; b: number }) => Math.hypot(c.r - bg.r, c.g - bg.g, c.b - bg.b);
  // The text colour is the most contrasting colour that is not a stray pixel.
  const ink = colors.filter((c) => distance(c) > 60 && c.n > data.length / 4 / 200).sort((p, q) => distance(q) - distance(p))[0];
  return { background: toHex(bg.r, bg.g, bg.b), color: ink ? toHex(ink.r, ink.g, ink.b) : '#000000' };
}
