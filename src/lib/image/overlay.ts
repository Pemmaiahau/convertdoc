/**
 * Watermark and border overlays applied to RGBA frames inside the image
 * worker. Watermarks need text rendering, so they use OffscreenCanvas
 * (available in workers on current Chrome, Edge, Firefox and Safari 16.4+).
 * Sizes are relative to the image so a batch of different-size photos looks
 * consistent.
 */
import { padToCanvas, parseHexColor, type RawImage } from './raw';

export type WatermarkPosition = 'center' | 'diagonal' | 'tile' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

export interface ImageWatermark {
  kind: 'text' | 'image';
  text: string;
  /** Font size as % of the image's shorter side. */
  fontSizePct: number;
  color: string;
  /** 0..1 */
  opacity: number;
  /** Degrees, ignored for 'diagonal' (which follows the image diagonal). */
  rotation: number;
  position: WatermarkPosition;
  /** PNG/JPEG logo bytes for kind 'image'. */
  image?: ArrayBuffer;
  /** Logo width as % of the image width. */
  imageWidthPct: number;
  /** Edge margin as % of the shorter side. */
  marginPct: number;
}

export interface BorderSpec {
  /** Border thickness; px, or % of the shorter side. */
  size: number;
  unit: 'px' | 'percent';
  color: string;
}

/** Thickness in pixels for an image of `w×h`. Pure; exported for tests. */
export function borderPixels(spec: BorderSpec, w: number, h: number): number {
  const px = spec.unit === 'percent' ? (Math.min(w, h) * spec.size) / 100 : spec.size;
  return Math.max(0, Math.min(2000, Math.round(px)));
}

export function addBorder(img: RawImage, spec: BorderSpec): RawImage {
  const b = borderPixels(spec, img.width, img.height);
  if (b <= 0) return img;
  return padToCanvas(img, img.width + b * 2, img.height + b * 2, parseHexColor(spec.color, { r: 255, g: 255, b: 255 }), b, b);
}

/** Anchor points (image px) for a watermark position. Pure; exported for tests. */
export function watermarkAnchors(position: WatermarkPosition, w: number, h: number, itemW: number, itemH: number, margin: number): { x: number; y: number }[] {
  const cx = w / 2;
  const cy = h / 2;
  switch (position) {
    case 'top-left':
      return [{ x: margin + itemW / 2, y: margin + itemH / 2 }];
    case 'top-right':
      return [{ x: w - margin - itemW / 2, y: margin + itemH / 2 }];
    case 'bottom-left':
      return [{ x: margin + itemW / 2, y: h - margin - itemH / 2 }];
    case 'bottom-right':
      return [{ x: w - margin - itemW / 2, y: h - margin - itemH / 2 }];
    case 'tile': {
      const stepX = Math.max(itemW * 1.6, w / 4);
      const stepY = Math.max(itemH * 3, h / 5);
      const out: { x: number; y: number }[] = [];
      let row = 0;
      for (let y = stepY / 2; y < h + stepY / 2; y += stepY, row++) {
        for (let x = (row % 2 ? stepX / 2 : 0) + stepX / 4; x < w + stepX / 2; x += stepX) out.push({ x, y });
      }
      return out;
    }
    default:
      return [{ x: cx, y: cy }];
  }
}

export const NO_OFFSCREEN_CANVAS = 'NO_OFFSCREEN_CANVAS';

type Canvas2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

/** OffscreenCanvas when available; a DOM canvas on the main thread otherwise. */
function makeContext(w: number, h: number): Canvas2D {
  if (typeof OffscreenCanvas !== 'undefined') {
    const ctx = new OffscreenCanvas(w, h).getContext('2d');
    if (ctx) return ctx;
  }
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (ctx) return ctx;
  }
  // Worker without OffscreenCanvas: the engine retries on the main thread.
  throw new Error(NO_OFFSCREEN_CANVAS);
}

export async function applyWatermark(img: RawImage, wm: ImageWatermark): Promise<RawImage> {
  const { width: w, height: h } = img;
  const ctx = makeContext(w, h);
  ctx.putImageData(new ImageData(img.data as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
  const short = Math.min(w, h);
  const margin = (short * wm.marginPct) / 100;
  ctx.globalAlpha = Math.max(0.02, Math.min(1, wm.opacity));

  if (wm.kind === 'text') {
    const text = wm.text.trim();
    if (!text) throw new Error('Enter the watermark text.');
    const size = Math.max(6, (short * wm.fontSizePct) / 100);
    ctx.font = `600 ${size}px system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Noto Sans Devanagari", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const c = parseHexColor(wm.color, { r: 255, g: 255, b: 255 });
    ctx.fillStyle = `rgb(${c.r},${c.g},${c.b})`;
    // A soft outline keeps light text readable on light photos.
    ctx.strokeStyle = (c.r + c.g + c.b) / 3 > 128 ? 'rgba(0,0,0,0.35)' : 'rgba(255,255,255,0.35)';
    ctx.lineWidth = Math.max(1, size / 24);
    const tw = ctx.measureText(text).width;
    const angle = wm.position === 'diagonal' ? -Math.atan2(h, w) : (wm.rotation * Math.PI) / 180;
    for (const a of watermarkAnchors(wm.position, w, h, tw, size, margin)) {
      ctx.save();
      ctx.translate(a.x, a.y);
      ctx.rotate(angle);
      ctx.strokeText(text, 0, 0);
      ctx.fillText(text, 0, 0);
      ctx.restore();
    }
  } else {
    if (!wm.image) throw new Error('Choose a PNG or JPG watermark image first.');
    const bitmap = await createImageBitmap(new Blob([wm.image]));
    const lw = Math.max(4, (w * wm.imageWidthPct) / 100);
    const lh = (bitmap.height / bitmap.width) * lw;
    const angle = wm.position === 'diagonal' ? -Math.atan2(h, w) : (wm.rotation * Math.PI) / 180;
    for (const a of watermarkAnchors(wm.position, w, h, lw, lh, margin)) {
      ctx.save();
      ctx.translate(a.x, a.y);
      ctx.rotate(angle);
      ctx.drawImage(bitmap, -lw / 2, -lh / 2, lw, lh);
      ctx.restore();
    }
    bitmap.close();
  }
  const out = ctx.getImageData(0, 0, w, h);
  return { data: out.data, width: w, height: h };
}
