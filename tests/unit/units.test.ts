import { describe, expect, it } from 'vitest';
import {
  computePlacement,
  dpiToPixelsPerMetre,
  fitAspect,
  fromPixels,
  noEnlarge,
  pixelsPerMetreToDpi,
  scaleByPercent,
  toPixels,
} from '@/lib/units';

describe('toPixels / fromPixels', () => {
  it('converts physical sizes at a DPI', () => {
    // Passport photo 35×45 mm at 300 DPI ≈ 413×531 px
    expect(toPixels(35, 'mm', 300)).toBe(413);
    expect(toPixels(45, 'mm', 300)).toBe(531);
    // A4 at 300 DPI = 2480×3508
    expect(toPixels(21, 'cm', 300)).toBe(2480);
    expect(toPixels(29.7, 'cm', 300)).toBe(3508);
    // 2 inches at 600 DPI = 1200 px
    expect(toPixels(2, 'in', 600)).toBe(1200);
    // px is identity (rounded)
    expect(toPixels(1024.4, 'px', 72)).toBe(1024);
  });

  it('round-trips', () => {
    const px = toPixels(10, 'cm', 150);
    expect(fromPixels(px, 'cm', 150)).toBeCloseTo(10, 1);
    expect(fromPixels(300, 'in', 300)).toBe(1);
    expect(fromPixels(300, 'mm', 300)).toBeCloseTo(25.4, 5);
  });

  it('rejects bad input', () => {
    expect(() => toPixels(-1, 'cm', 300)).toThrow(RangeError);
    expect(() => toPixels(1, 'cm', 0)).toThrow(RangeError);
    expect(() => fromPixels(1, 'cm', -5)).toThrow(RangeError);
  });

  it('converts DPI to pixels per metre for PNG pHYs', () => {
    expect(dpiToPixelsPerMetre(72)).toBe(2835);
    expect(dpiToPixelsPerMetre(300)).toBe(11811);
    expect(pixelsPerMetreToDpi(11811)).toBe(300);
  });
});

describe('aspect helpers', () => {
  it('scales by percent', () => {
    expect(scaleByPercent({ width: 1000, height: 500 }, 50)).toEqual({ width: 500, height: 250 });
    expect(scaleByPercent({ width: 3, height: 3 }, 10)).toEqual({ width: 1, height: 1 });
  });
  it('derives the missing dimension', () => {
    expect(fitAspect({ width: 1600, height: 900 }, 800)).toEqual({ width: 800, height: 450 });
    expect(fitAspect({ width: 1600, height: 900 }, undefined, 450)).toEqual({ width: 800, height: 450 });
    expect(fitAspect({ width: 1600, height: 900 }, 100, 100)).toEqual({ width: 100, height: 100 });
    expect(fitAspect({ width: 1600, height: 900 })).toEqual({ width: 1600, height: 900 });
  });
  it('never enlarges when asked', () => {
    expect(noEnlarge({ width: 800, height: 600 }, { width: 400, height: 300 })).toEqual({ width: 400, height: 300 });
    expect(noEnlarge({ width: 800, height: 600 }, { width: 1600, height: 1200 })).toEqual({ width: 800, height: 600 });
    expect(noEnlarge({ width: 800, height: 600 }, { width: 1600, height: 600 })).toEqual({ width: 800, height: 300 });
  });
});

describe('computePlacement', () => {
  const src = { width: 1000, height: 500 };
  it('contain adds padding', () => {
    const p = computePlacement(src, { width: 500, height: 500 }, 'contain');
    expect(p.canvas).toEqual({ width: 500, height: 500 });
    expect(p).toMatchObject({ dx: 0, dy: 125, dw: 500, dh: 250, sx: 0, sy: 0, sw: 1000, sh: 500 });
  });
  it('cover crops centrally', () => {
    const p = computePlacement(src, { width: 500, height: 500 }, 'cover');
    expect(p).toMatchObject({ dx: 0, dy: 0, dw: 500, dh: 500, sx: 250, sy: 0, sw: 500, sh: 500 });
  });
  it('stretch distorts', () => {
    const p = computePlacement(src, { width: 300, height: 300 }, 'stretch');
    expect(p).toMatchObject({ dx: 0, dy: 0, dw: 300, dh: 300, sw: 1000, sh: 500 });
  });
});
