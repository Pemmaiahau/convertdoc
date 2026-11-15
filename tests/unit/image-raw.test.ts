import { describe, expect, it } from 'vitest';
import { applyOrientation, clampRect, crop, flattenAlpha, flip, hasAlpha, padToCanvas, parseHexColor, rotate, scaleNearest, type RawImage } from '@/lib/image/raw';

/** 2×2 image with distinct pixels: R G / B W */
function sample(): RawImage {
  return {
    width: 2,
    height: 2,
    data: new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]),
  };
}
const px = (img: RawImage, x: number, y: number) => Array.from(img.data.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));

describe('raw ops', () => {
  it('rotates 90° clockwise', () => {
    const r = rotate(sample(), 90);
    expect([r.width, r.height]).toEqual([2, 2]);
    // top-left becomes top-right
    expect(px(r, 1, 0)).toEqual([255, 0, 0, 255]);
    expect(px(r, 0, 0)).toEqual([0, 0, 255, 255]);
  });
  it('rotates 180° and 270°', () => {
    const r = rotate(sample(), 180);
    expect(px(r, 1, 1)).toEqual([255, 0, 0, 255]);
    const q = rotate(sample(), 270);
    expect(px(q, 0, 1)).toEqual([255, 0, 0, 255]);
    expect(px(q, 0, 0)).toEqual([0, 255, 0, 255]);
  });
  it('rotating a 3×1 image swaps dimensions', () => {
    const img: RawImage = { width: 3, height: 1, data: new Uint8ClampedArray(12).fill(9) };
    const r = rotate(img, 90);
    expect([r.width, r.height]).toEqual([1, 3]);
    expect(rotate(r, 270)).toEqual(img);
  });
  it('flips', () => {
    const h = flip(sample(), true, false);
    expect(px(h, 0, 0)).toEqual([0, 255, 0, 255]);
    const v = flip(sample(), false, true);
    expect(px(v, 0, 0)).toEqual([0, 0, 255, 255]);
    expect(flip(sample(), false, false)).toEqual(sample());
  });
  it('applies EXIF orientation', () => {
    expect(applyOrientation(sample(), 1)).toEqual(sample());
    expect(applyOrientation(sample(), 6)).toEqual(rotate(sample(), 90));
    expect(applyOrientation(sample(), 8)).toEqual(rotate(sample(), 270));
    expect(applyOrientation(sample(), 3)).toEqual(rotate(sample(), 180));
    expect(applyOrientation(sample(), 2)).toEqual(flip(sample(), true, false));
  });
  it('crops and clamps', () => {
    const c = crop(sample(), { x: 1, y: 0, width: 1, height: 2 });
    expect([c.width, c.height]).toEqual([1, 2]);
    expect(px(c, 0, 0)).toEqual([0, 255, 0, 255]);
    expect(clampRect({ x: -5, y: -5, width: 100, height: 100 }, 10, 8)).toEqual({ x: 0, y: 0, width: 10, height: 8 });
    expect(clampRect({ x: 9, y: 7, width: 5, height: 5 }, 10, 8)).toEqual({ x: 9, y: 7, width: 1, height: 1 });
  });
  it('flattens alpha onto a background', () => {
    const img: RawImage = { width: 1, height: 1, data: new Uint8ClampedArray([255, 0, 0, 128]) };
    expect(hasAlpha(img)).toBe(true);
    const f = flattenAlpha(img, { r: 255, g: 255, b: 255 });
    expect(hasAlpha(f)).toBe(false);
    expect(px(f, 0, 0)).toEqual([255, 127, 127, 255]);
  });
  it('parses hex colours', () => {
    expect(parseHexColor('#ff8800')).toEqual({ r: 255, g: 136, b: 0 });
    expect(parseHexColor('#f80')).toEqual({ r: 255, g: 136, b: 0 });
    expect(parseHexColor('nope')).toEqual({ r: 255, g: 255, b: 255 });
  });
  it('pads to a canvas', () => {
    const p = padToCanvas(sample(), 4, 4, { r: 1, g: 2, b: 3 }, 1, 1);
    expect(px(p, 0, 0)).toEqual([1, 2, 3, 255]);
    expect(px(p, 1, 1)).toEqual([255, 0, 0, 255]);
    const t = padToCanvas(sample(), 4, 4, null, 1, 1);
    expect(px(t, 0, 0)).toEqual([0, 0, 0, 0]);
  });
  it('scales nearest', () => {
    const s = scaleNearest(sample(), 4, 4);
    expect(px(s, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(px(s, 3, 3)).toEqual([255, 255, 255, 255]);
  });
});
