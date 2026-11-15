import { describe, expect, it } from 'vitest';
import { groupSuffix, planSplit, validateRanges } from '@/lib/pdf/split-plan';
import { fitBox, gridCells, mmToPt, PAGE_SIZES, ptToMm, pxToPt, resolvePage } from '@/lib/pdf/page-sizes';

const base = { ranges: '', n: 1, selected: [], separate: false, maxBytes: 0 };

describe('planSplit', () => {
  it('ranges → one group per comma part', () => {
    expect(planSplit({ ...base, mode: 'ranges', ranges: '1-2,4,6-' }, 7)).toEqual([[1, 2], [4], [6, 7]]);
  });
  it('every page', () => {
    expect(planSplit({ ...base, mode: 'every' }, 3)).toEqual([[1], [2], [3]]);
  });
  it('every N pages', () => {
    expect(planSplit({ ...base, mode: 'everyN', n: 3 }, 7)).toEqual([[1, 2, 3], [4, 5, 6], [7]]);
  });
  it('selected pages together or separately', () => {
    expect(planSplit({ ...base, mode: 'selected', selected: [5, 2, 2, 9] }, 6)).toEqual([[2, 5]]);
    expect(planSplit({ ...base, mode: 'selected', selected: [5, 2], separate: true }, 6)).toEqual([[2], [5]]);
    expect(() => planSplit({ ...base, mode: 'selected', selected: [] }, 6)).toThrow();
  });
  it('validates ranges', () => {
    expect(validateRanges('1-3', 10)).toBeNull();
    expect(validateRanges('0-3', 10)).toMatch(/out of range/);
    expect(validateRanges('abc', 10)).toMatch(/Invalid/);
  });
  it('names groups', () => {
    expect(groupSuffix([4])).toBe('page-4');
    expect(groupSuffix([1, 2, 3])).toBe('pages-1-3');
    expect(groupSuffix([2, 5])).toBe('pages-2_5');
  });
});

describe('page sizes', () => {
  it('converts units', () => {
    expect(mmToPt(25.4)).toBeCloseTo(72, 5);
    expect(ptToMm(72)).toBeCloseTo(25.4, 5);
    expect(pxToPt(300, 300)).toBe(72);
    expect(PAGE_SIZES.a4.width).toBeCloseTo(595.28, 2);
  });
  it('resolves page boxes', () => {
    expect(resolvePage('a4', 'portrait', 100, 50)).toEqual({ width: PAGE_SIZES.a4.width, height: PAGE_SIZES.a4.height });
    expect(resolvePage('a4', 'auto', 100, 50)).toEqual({ width: PAGE_SIZES.a4.height, height: PAGE_SIZES.a4.width });
    expect(resolvePage('letter', 'landscape', 50, 100)).toEqual({ width: 792, height: 612 });
    expect(resolvePage('fit', 'auto', 960, 480, 96)).toEqual({ width: 720, height: 360 });
  });
  it('fits boxes', () => {
    expect(fitBox(200, 100, 100, 100, 'contain')).toEqual({ width: 100, height: 50 });
    expect(fitBox(200, 100, 100, 100, 'cover')).toEqual({ width: 200, height: 100 });
  });
  it('lays out grids', () => {
    const cells = gridCells(4, 100, 100, 10);
    expect(cells).toHaveLength(4);
    expect(cells[3]).toEqual({ x: 55, y: 55, width: 45, height: 45 });
    const two = gridCells(2, 200, 100, 0);
    expect(two[1]!.x).toBe(100); // side by side on a landscape box
    const twoPortrait = gridCells(2, 100, 200, 0);
    expect(twoPortrait[1]!.y).toBe(100);
  });
});
