/**
 * Raw RGBA pixel operations. Everything here is pure and synchronous so it
 * can run in a worker and be unit-tested in Node.
 */
export interface RawImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export function createRaw(width: number, height: number): RawImage {
  return { data: new Uint8ClampedArray(width * height * 4), width, height };
}

export function cloneRaw(img: RawImage): RawImage {
  return { data: new Uint8ClampedArray(img.data), width: img.width, height: img.height };
}

export function hasAlpha(img: RawImage): boolean {
  const d = img.data;
  for (let i = 3; i < d.length; i += 4) if (d[i] !== 255) return true;
  return false;
}

export interface RGB {
  r: number;
  g: number;
  b: number;
}

/** Parse #rgb, #rrggbb or #rrggbbaa into RGB (alpha ignored). */
export function parseHexColor(hex: string, fallback: RGB = { r: 255, g: 255, b: 255 }): RGB {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(hex.trim());
  if (!m) return fallback;
  let h = m[1]!;
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
}

/** Composite the image over a solid colour, producing fully opaque pixels. */
export function flattenAlpha(img: RawImage, bg: RGB): RawImage {
  const out = cloneRaw(img);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3]! / 255;
    if (a === 1) continue;
    d[i] = Math.round(d[i]! * a + bg.r * (1 - a));
    d[i + 1] = Math.round(d[i + 1]! * a + bg.g * (1 - a));
    d[i + 2] = Math.round(d[i + 2]! * a + bg.b * (1 - a));
    d[i + 3] = 255;
  }
  return out;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Clamp a rectangle to the image bounds and integer coordinates. */
export function clampRect(rect: Rect, width: number, height: number): Rect {
  const x = Math.max(0, Math.min(width - 1, Math.round(rect.x)));
  const y = Math.max(0, Math.min(height - 1, Math.round(rect.y)));
  const w = Math.max(1, Math.min(width - x, Math.round(rect.width)));
  const h = Math.max(1, Math.min(height - y, Math.round(rect.height)));
  return { x, y, width: w, height: h };
}

export function crop(img: RawImage, rect: Rect): RawImage {
  const r = clampRect(rect, img.width, img.height);
  if (r.x === 0 && r.y === 0 && r.width === img.width && r.height === img.height) return img;
  const out = createRaw(r.width, r.height);
  const rowBytes = r.width * 4;
  for (let y = 0; y < r.height; y++) {
    const srcStart = ((r.y + y) * img.width + r.x) * 4;
    out.data.set(img.data.subarray(srcStart, srcStart + rowBytes), y * rowBytes);
  }
  return out;
}

/** Rotate clockwise by 0/90/180/270 degrees. */
export function rotate(img: RawImage, degrees: 0 | 90 | 180 | 270): RawImage {
  if (degrees === 0) return img;
  const { width: w, height: h, data: s } = img;
  const out = degrees === 180 ? createRaw(w, h) : createRaw(h, w);
  const d = out.data;
  const src32 = new Uint32Array(s.buffer, s.byteOffset, w * h);
  const dst32 = new Uint32Array(d.buffer, d.byteOffset, w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = src32[y * w + x]!;
      let di: number;
      if (degrees === 90) di = x * h + (h - 1 - y);
      else if (degrees === 180) di = (h - 1 - y) * w + (w - 1 - x);
      else di = (w - 1 - x) * h + y;
      dst32[di] = v;
    }
  }
  return out;
}

export function flip(img: RawImage, horizontal: boolean, vertical: boolean): RawImage {
  if (!horizontal && !vertical) return img;
  const { width: w, height: h, data: s } = img;
  const out = createRaw(w, h);
  const src32 = new Uint32Array(s.buffer, s.byteOffset, w * h);
  const dst32 = new Uint32Array(out.data.buffer, out.data.byteOffset, w * h);
  for (let y = 0; y < h; y++) {
    const sy = vertical ? h - 1 - y : y;
    for (let x = 0; x < w; x++) {
      const sx = horizontal ? w - 1 - x : x;
      dst32[y * w + x] = src32[sy * w + sx]!;
    }
  }
  return out;
}

/**
 * Apply an EXIF orientation value (1..8) so that the pixels are upright.
 * Orientation semantics follow the EXIF spec (the value describes how the
 * stored image must be transformed to display correctly).
 */
export function applyOrientation(img: RawImage, orientation: number | undefined): RawImage {
  switch (orientation) {
    case 2:
      return flip(img, true, false);
    case 3:
      return rotate(img, 180);
    case 4:
      return flip(img, false, true);
    case 5:
      return rotate(flip(img, true, false), 90);
    case 6:
      return rotate(img, 90);
    case 7:
      return rotate(flip(img, true, false), 270);
    case 8:
      return rotate(img, 270);
    default:
      return img;
  }
}

/** Does this orientation swap width and height? */
export function orientationSwapsAxes(orientation: number | undefined): boolean {
  return orientation === 5 || orientation === 6 || orientation === 7 || orientation === 8;
}

/** Draw `src` centred on a new canvas of `width×height` filled with `bg` (or transparent). */
export function padToCanvas(src: RawImage, width: number, height: number, bg: RGB | null, dx: number, dy: number): RawImage {
  const out = createRaw(width, height);
  if (bg) {
    const d = out.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = bg.r;
      d[i + 1] = bg.g;
      d[i + 2] = bg.b;
      d[i + 3] = 255;
    }
  }
  for (let y = 0; y < src.height; y++) {
    const ty = dy + y;
    if (ty < 0 || ty >= height) continue;
    const sx0 = Math.max(0, -dx);
    const sx1 = Math.min(src.width, width - dx);
    if (sx1 <= sx0) continue;
    out.data.set(src.data.subarray((y * src.width + sx0) * 4, (y * src.width + sx1) * 4), (ty * width + dx + sx0) * 4);
  }
  return out;
}

/** Nearest-neighbour scale; used only for thumbnails and tiny ICO sizes fallback. */
export function scaleNearest(src: RawImage, width: number, height: number): RawImage {
  const out = createRaw(width, height);
  const s32 = new Uint32Array(src.data.buffer, src.data.byteOffset, src.width * src.height);
  const d32 = new Uint32Array(out.data.buffer, out.data.byteOffset, width * height);
  for (let y = 0; y < height; y++) {
    const sy = Math.min(src.height - 1, Math.floor((y * src.height) / height));
    for (let x = 0; x < width; x++) {
      const sx = Math.min(src.width - 1, Math.floor((x * src.width) / width));
      d32[y * width + x] = s32[sy * src.width + sx]!;
    }
  }
  return out;
}
