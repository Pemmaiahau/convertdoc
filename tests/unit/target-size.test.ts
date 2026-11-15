import { describe, expect, it } from 'vitest';
import { fitToTargetSize } from '@/lib/image/target-size';
import { computeTarget, defaultResizeOptions } from '@/tools/resize-image/index';
import { findPreset, presetGroups, presetPixels } from '@/tools/resize-image/presets';

/** Fake encoder: bytes ∝ pixels × quality. */
function fakeEncoder(bytesPerPixelAtQ100 = 0.5) {
  return async (img: { w: number; h: number }, q: number) => ({ bytes: Math.round(img.w * img.h * bytesPerPixelAtQ100 * (q / 100) + 200), payload: { q } });
}
const resize = async (_img: { w: number; h: number }, w: number, h: number) => ({ w, h });

describe('fitToTargetSize', () => {
  it('finds the highest quality under the limit', async () => {
    const r = await fitToTargetSize({ image: { w: 1000, h: 1000 }, width: 1000, height: 1000, maxBytes: 200_000, encode: fakeEncoder(), resize, hasQuality: true });
    expect(r.hit).toBe(true);
    expect(r.bytes).toBeLessThanOrEqual(200_000);
    expect(r.quality).toBeGreaterThanOrEqual(39);
    expect(r.quality).toBeLessThanOrEqual(40);
    expect([r.width, r.height]).toEqual([1000, 1000]);
  });
  it('reduces dimensions when the lowest quality is still too big', async () => {
    const r = await fitToTargetSize({ image: { w: 4000, h: 3000 }, width: 4000, height: 3000, maxBytes: 50_000, encode: fakeEncoder(), resize, hasQuality: true });
    expect(r.hit).toBe(true);
    expect(r.width).toBeLessThan(4000);
    expect(r.bytes).toBeLessThanOrEqual(50_000);
  });
  it('honours a minimum size when possible', async () => {
    const r = await fitToTargetSize({ image: { w: 1000, h: 1000 }, width: 1000, height: 1000, maxBytes: 50_000, minBytes: 20_000, encode: fakeEncoder(), resize, hasQuality: true });
    expect(r.bytes).toBeGreaterThanOrEqual(20_000);
    expect(r.bytes).toBeLessThanOrEqual(50_000);
    expect(r.hit).toBe(true);
  });
  it('only scales dimensions for formats without quality', async () => {
    const calls: number[] = [];
    const r = await fitToTargetSize({
      image: { w: 2000, h: 2000 },
      width: 2000,
      height: 2000,
      maxBytes: 100_000,
      encode: async (img, q) => {
        calls.push(q);
        return { bytes: img.w * img.h * 0.5, payload: null };
      },
      resize,
      hasQuality: false,
    });
    expect(calls.every((q) => q === 100)).toBe(true);
    expect(r.bytes).toBeLessThanOrEqual(100_000);
    expect(r.width).toBeLessThan(2000);
  });
  it('gives up gracefully at the minimum dimension', async () => {
    const r = await fitToTargetSize({ image: { w: 100, h: 100 }, width: 100, height: 100, maxBytes: 10, encode: fakeEncoder(), resize, hasQuality: true, maxRounds: 3 });
    expect(r.hit).toBe(false);
    expect(r.bytes).toBeGreaterThan(10);
  });
});

describe('resize target computation', () => {
  const original = { width: 4000, height: 3000 };
  it('pixels with locked ratio', () => {
    expect(computeTarget({ ...defaultResizeOptions, mode: 'px', width: 800, height: undefined }, original)).toMatchObject({ width: 800, height: 600 });
    expect(computeTarget({ ...defaultResizeOptions, mode: 'px', width: undefined, height: 300 }, original)).toMatchObject({ width: 400, height: 300 });
  });
  it('pixels unlocked uses fit mode', () => {
    const t = computeTarget({ ...defaultResizeOptions, mode: 'px', width: 500, height: 500, lockRatio: false, fit: 'cover' }, original);
    expect(t).toMatchObject({ width: 500, height: 500, fit: 'cover' });
  });
  it('percent', () => {
    expect(computeTarget({ ...defaultResizeOptions, mode: 'percent', percent: 25 }, original)).toMatchObject({ width: 1000, height: 750 });
  });
  it('physical size at DPI', () => {
    const t = computeTarget({ ...defaultResizeOptions, mode: 'physical', physWidth: 3.5, physHeight: 4.5, unit: 'cm', dpi: 300 }, original);
    expect(t).toMatchObject({ width: 413, height: 531, dpi: 300 });
  });
  it('preset and per-item override', () => {
    const t = computeTarget({ ...defaultResizeOptions, mode: 'preset', presetId: 'instagram-post' }, original);
    expect(t).toMatchObject({ width: 1080, height: 1080, fit: 'cover' });
    const p = computeTarget({ ...defaultResizeOptions, mode: 'px', separate: true, perItem: { a: { width: 200 } } }, original, 'a');
    expect(p).toMatchObject({ width: 200, height: 150 });
  });
});

describe('presets.json', () => {
  it('is well-formed', () => {
    const ids = new Set<string>();
    for (const g of presetGroups) {
      expect(['social', 'india', 'visa', 'generic']).toContain(g.id);
      for (const p of g.presets) {
        expect(ids.has(p.id), `duplicate ${p.id}`).toBe(false);
        ids.add(p.id);
        const px = presetPixels(p);
        expect(px.width).toBeGreaterThan(0);
        expect(px.height).toBeGreaterThan(0);
        if (p.minKb != null) expect(p.minKb).toBeLessThan(p.maxKb!);
      }
    }
    expect(findPreset('passport-india')?.group.verify).toBe(true);
    expect(presetPixels(findPreset('passport-india')!.preset)).toEqual({ width: 413, height: 531, dpi: 300 });
  });
});
