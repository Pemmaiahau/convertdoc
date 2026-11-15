import { describe, expect, it } from 'vitest';
import { addBorder, borderPixels, watermarkAnchors } from '@/lib/image/overlay';
import { composeSheet, layoutSheet, PHOTO_STANDARDS, SHEET_SIZES } from '@/lib/image/sheet';
import { displayBoxToUser } from '@/lib/pdf/page-sizes';
import type { RawImage } from '@/lib/image/raw';

const solid = (w: number, h: number, v = 200): RawImage => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(v) });
const px = (img: RawImage, x: number, y: number) => Array.from(img.data.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));

describe('border', () => {
  it('computes thickness in px or percent of the shorter side', () => {
    expect(borderPixels({ size: 10, unit: 'px', color: '#fff' }, 400, 300)).toBe(10);
    expect(borderPixels({ size: 5, unit: 'percent', color: '#fff' }, 400, 300)).toBe(15);
    expect(borderPixels({ size: -3, unit: 'px', color: '#fff' }, 400, 300)).toBe(0);
  });
  it('grows the canvas and fills the edge with the colour', () => {
    const out = addBorder(solid(4, 2), { size: 3, unit: 'px', color: '#ff0000' });
    expect([out.width, out.height]).toEqual([10, 8]);
    expect(px(out, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(px(out, 3, 3)).toEqual([200, 200, 200, 200]);
    expect(addBorder(solid(4, 2), { size: 0, unit: 'px', color: '#000' })).toEqual(solid(4, 2));
  });
});

describe('watermark anchors', () => {
  it('places corners inside the margin', () => {
    expect(watermarkAnchors('top-left', 1000, 800, 200, 40, 20)).toEqual([{ x: 120, y: 40 }]);
    expect(watermarkAnchors('bottom-right', 1000, 800, 200, 40, 20)).toEqual([{ x: 880, y: 760 }]);
    expect(watermarkAnchors('center', 1000, 800, 200, 40, 20)).toEqual([{ x: 500, y: 400 }]);
  });
  it('tiles across the whole image', () => {
    const tiles = watermarkAnchors('tile', 1000, 800, 200, 40, 20);
    expect(tiles.length).toBeGreaterThanOrEqual(8);
    expect(tiles.every((t) => t.x >= 0 && t.y >= 0)).toBe(true);
  });
});

describe('passport sheet layout', () => {
  const p3545 = PHOTO_STANDARDS.find((p) => p.id === '35x45')!;
  const s4x6 = SHEET_SIZES.find((s) => s.id === '4x6')!;
  const a4 = SHEET_SIZES.find((s) => s.id === 'a4')!;
  it('fits eight 35×45 mm photos on a 4×6 in sheet at 300 DPI', () => {
    const l = layoutSheet(p3545, s4x6, 300, 2, 3);
    expect(l.cells).toHaveLength(8);
    expect([l.photoW, l.photoH]).toEqual([413, 531]);
    // landscape 6×4 holds 4×2
    expect(l.landscape).toBe(true);
    expect([l.sheetW, l.sheetH]).toEqual([1800, 1200]);
  });
  it('fits many more on A4 and respects a copy limit', () => {
    expect(layoutSheet(p3545, a4, 300, 2, 3).cells.length).toBeGreaterThanOrEqual(30);
    expect(layoutSheet(p3545, a4, 300, 2, 3, 4).cells).toHaveLength(4);
  });
  it('keeps every cell inside the sheet', () => {
    const l = layoutSheet(PHOTO_STANDARDS.find((p) => p.id === '2x2in')!, s4x6, 300, 2, 3);
    for (const c of l.cells) {
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.y).toBeGreaterThanOrEqual(0);
      expect(c.x + l.photoW).toBeLessThanOrEqual(l.sheetW);
      expect(c.y + l.photoH).toBeLessThanOrEqual(l.sheetH);
    }
  });
  it('composes copies and cut lines onto a white sheet', () => {
    const l = { sheetW: 20, sheetH: 10, photoW: 4, photoH: 4, cols: 2, rows: 1, cells: [{ x: 2, y: 2 }, { x: 10, y: 2 }], landscape: false };
    const sheet = composeSheet(solid(4, 4, 50), l, true);
    expect(px(sheet, 0, 0)).toEqual([255, 255, 255, 255]);
    expect(px(sheet, 3, 3)).toEqual([50, 50, 50, 50]);
    expect(px(sheet, 1, 1)).toEqual([170, 170, 170, 255]); // cut line corner
    expect(px(sheet, 11, 3)).toEqual([50, 50, 50, 50]);
  });
});

describe('signature placement on rotated pages', () => {
  // Letter page 612×792. A 100×50 box placed at visual (50, 60).
  it('maps display coordinates for every rotation', () => {
    expect(displayBoxToUser(0, 612, 792, 50, 60, 50)).toEqual({ x: 50, y: 682, rotate: 0 });
    expect(displayBoxToUser(90, 612, 792, 50, 60, 50)).toEqual({ x: 110, y: 50, rotate: 90 });
    expect(displayBoxToUser(180, 612, 792, 50, 60, 50)).toEqual({ x: 562, y: 110, rotate: 180 });
    expect(displayBoxToUser(270, 612, 792, 50, 60, 50)).toEqual({ x: 502, y: 742, rotate: 270 });
    expect(displayBoxToUser(-90, 612, 792, 50, 60, 50)).toEqual(displayBoxToUser(270, 612, 792, 50, 60, 50));
  });
});
