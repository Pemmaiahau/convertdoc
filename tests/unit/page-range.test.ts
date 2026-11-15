import { describe, expect, it } from 'vitest';
import { chunkPages, formatPageRange, parsePageGroups, parsePageRange } from '@/lib/page-range';

describe('parsePageRange', () => {
  it('parses ranges, singles and mixes', () => {
    expect(parsePageRange('1-3,5,8-10', 10)).toEqual([1, 2, 3, 5, 8, 9, 10]);
    expect(parsePageRange(' 2 , 4 - 5 ', 10)).toEqual([2, 4, 5]);
    expect(parsePageRange('3;1', 5)).toEqual([3, 1]);
  });
  it('supports open-ended ranges', () => {
    expect(parsePageRange('8-', 10)).toEqual([8, 9, 10]);
    expect(parsePageRange('-2', 10)).toEqual([1, 2]);
  });
  it('de-duplicates while preserving order', () => {
    expect(parsePageRange('1-3,2,3-4', 10)).toEqual([1, 2, 3, 4]);
  });
  it('rejects bad input', () => {
    expect(() => parsePageRange('', 10)).toThrow();
    expect(() => parsePageRange('0-2', 10)).toThrow(RangeError);
    expect(() => parsePageRange('5-11', 10)).toThrow(RangeError);
    expect(() => parsePageRange('5-3', 10)).toThrow(RangeError);
    expect(() => parsePageRange('a-b', 10)).toThrow();
    expect(() => parsePageRange('-', 10)).toThrow();
    expect(() => parsePageRange('1', 0)).toThrow(RangeError);
  });
});

describe('parsePageGroups', () => {
  it('keeps comma-separated parts as separate groups', () => {
    expect(parsePageGroups('1-2,4,6-7', 10)).toEqual([[1, 2], [4], [6, 7]]);
  });
});

describe('chunkPages', () => {
  it('chunks into groups of n', () => {
    expect(chunkPages(7, 3)).toEqual([[1, 2, 3], [4, 5, 6], [7]]);
    expect(chunkPages(3, 1)).toEqual([[1], [2], [3]]);
    expect(() => chunkPages(3, 0)).toThrow(RangeError);
  });
});

describe('formatPageRange', () => {
  it('compacts consecutive pages', () => {
    expect(formatPageRange([1, 2, 3, 5, 8, 9, 10])).toBe('1-3,5,8-10');
    expect(formatPageRange([4, 2, 3, 1])).toBe('1-4');
    expect(formatPageRange([7])).toBe('7');
    expect(formatPageRange([])).toBe('');
  });
});
