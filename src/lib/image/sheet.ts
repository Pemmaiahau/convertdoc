/**
 * Passport-photo print sheets: crop/resize one photo to a physical size and
 * tile copies on a 4×6 in, 5×7 in or A4 sheet with gaps and cut lines.
 */
import { toPixels } from '../units';
import { createRaw, parseHexColor, padToCanvas, type RawImage } from './raw';

export interface PhotoStandard {
  id: string;
  label: string;
  widthMm: number;
  heightMm: number;
}

export const PHOTO_STANDARDS: PhotoStandard[] = [
  { id: '35x45', label: '35 × 45 mm (India, UK, EU/Schengen, Canada visa)', widthMm: 35, heightMm: 45 },
  { id: '2x2in', label: '2 × 2 in / 51 × 51 mm (US, India OCI)', widthMm: 50.8, heightMm: 50.8 },
  { id: '33x48', label: '33 × 48 mm (China visa)', widthMm: 33, heightMm: 48 },
  { id: '35x35', label: '35 × 35 mm (India PAN/visa forms)', widthMm: 35, heightMm: 35 },
  { id: '25x35', label: '25 × 35 mm (stamp size)', widthMm: 25, heightMm: 35 },
];

export interface SheetSize {
  id: string;
  label: string;
  widthMm: number;
  heightMm: number;
}

export const SHEET_SIZES: SheetSize[] = [
  { id: '4x6', label: '4 × 6 in (10 × 15 cm photo print)', widthMm: 101.6, heightMm: 152.4 },
  { id: '5x7', label: '5 × 7 in (13 × 18 cm)', widthMm: 127, heightMm: 177.8 },
  { id: 'a4', label: 'A4 (210 × 297 mm)', widthMm: 210, heightMm: 297 },
  { id: 'letter', label: 'Letter (8.5 × 11 in)', widthMm: 215.9, heightMm: 279.4 },
];

export interface SheetLayout {
  sheetW: number;
  sheetH: number;
  photoW: number;
  photoH: number;
  cols: number;
  rows: number;
  /** Top-left pixel of each photo cell. */
  cells: { x: number; y: number }[];
  /** True when the sheet was rotated to landscape to fit more photos. */
  landscape: boolean;
}

/**
 * Compute how many photos fit (in pixels at `dpi`), trying both sheet
 * orientations and keeping the one that fits more. `copies` caps the count
 * (0 = as many as fit). Pure; exported for tests.
 */
export function layoutSheet(photo: { widthMm: number; heightMm: number }, sheet: { widthMm: number; heightMm: number }, dpi: number, gapMm: number, marginMm: number, copies = 0): SheetLayout {
  const pw = toPixels(photo.widthMm, 'mm', dpi);
  const ph = toPixels(photo.heightMm, 'mm', dpi);
  const gap = toPixels(gapMm, 'mm', dpi);
  const margin = toPixels(marginMm, 'mm', dpi);
  const fit = (sw: number, sh: number) => {
    const cols = Math.max(0, Math.floor((sw - margin * 2 + gap) / (pw + gap)));
    const rows = Math.max(0, Math.floor((sh - margin * 2 + gap) / (ph + gap)));
    return { cols, rows, sw, sh };
  };
  const portrait = fit(toPixels(sheet.widthMm, 'mm', dpi), toPixels(sheet.heightMm, 'mm', dpi));
  const land = fit(portrait.sh, portrait.sw);
  const best = land.cols * land.rows > portrait.cols * portrait.rows ? land : portrait;
  const max = best.cols * best.rows;
  const count = copies > 0 ? Math.min(copies, max) : max;
  // Centre the used grid on the sheet.
  const usedCols = Math.min(best.cols, count);
  const usedRows = Math.ceil(count / Math.max(1, best.cols));
  const gridW = usedCols * pw + Math.max(0, usedCols - 1) * gap;
  const gridH = usedRows * ph + Math.max(0, usedRows - 1) * gap;
  const ox = Math.round((best.sw - gridW) / 2);
  const oy = Math.round((best.sh - gridH) / 2);
  const cells: { x: number; y: number }[] = [];
  for (let i = 0; i < count; i++) {
    const c = i % best.cols;
    const r = Math.floor(i / best.cols);
    cells.push({ x: ox + c * (pw + gap), y: oy + r * (ph + gap) });
  }
  return { sheetW: best.sw, sheetH: best.sh, photoW: pw, photoH: ph, cols: best.cols, rows: best.rows, cells, landscape: best === land && land !== portrait };
}

/** Draw `photo` (already pw×ph) into every cell, with optional cut lines. */
export function composeSheet(photo: RawImage, layout: SheetLayout, cutLines: boolean, background = '#ffffff'): RawImage {
  const bg = parseHexColor(background, { r: 255, g: 255, b: 255 });
  const sheet = padToCanvas(createRaw(0, 0), layout.sheetW, layout.sheetH, bg, 0, 0);
  const d = sheet.data;
  const W = layout.sheetW;
  for (const cell of layout.cells) {
    for (let y = 0; y < photo.height; y++) {
      const ty = cell.y + y;
      if (ty < 0 || ty >= layout.sheetH) continue;
      d.set(photo.data.subarray(y * photo.width * 4, (y + 1) * photo.width * 4), (ty * W + cell.x) * 4);
    }
    if (cutLines) {
      // 1 px light-grey rectangle just outside the photo.
      const x0 = cell.x - 1;
      const y0 = cell.y - 1;
      const x1 = cell.x + photo.width;
      const y1 = cell.y + photo.height;
      const put = (x: number, y: number) => {
        if (x < 0 || y < 0 || x >= W || y >= layout.sheetH) return;
        const o = (y * W + x) * 4;
        d[o] = d[o + 1] = d[o + 2] = 170;
        d[o + 3] = 255;
      };
      for (let x = x0; x <= x1; x++) {
        put(x, y0);
        put(x, y1);
      }
      for (let y = y0; y <= y1; y++) {
        put(x0, y);
        put(x1, y);
      }
    }
  }
  return sheet;
}
