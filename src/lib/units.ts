/**
 * Size maths for physical units at a given DPI.
 * 1 inch = 25.4 mm = 2.54 cm. Pixels = inches × DPI.
 */
export type LengthUnit = 'px' | 'cm' | 'mm' | 'in';

export const STANDARD_DPIS = [72, 96, 150, 300, 600] as const;

export function unitToInches(value: number, unit: LengthUnit, dpi: number): number {
  switch (unit) {
    case 'px':
      return value / dpi;
    case 'cm':
      return value / 2.54;
    case 'mm':
      return value / 25.4;
    case 'in':
      return value;
  }
}

/** Convert a physical length (or px) to whole pixels at `dpi`. */
export function toPixels(value: number, unit: LengthUnit, dpi: number): number {
  if (!Number.isFinite(value) || value < 0) throw new RangeError('value must be a non-negative number');
  if (!Number.isFinite(dpi) || dpi <= 0) throw new RangeError('dpi must be positive');
  if (unit === 'px') return Math.round(value);
  return Math.round(unitToInches(value, unit, dpi) * dpi);
}

/** Convert pixels to a physical length at `dpi`. */
export function fromPixels(px: number, unit: LengthUnit, dpi: number): number {
  if (!Number.isFinite(dpi) || dpi <= 0) throw new RangeError('dpi must be positive');
  const inches = px / dpi;
  switch (unit) {
    case 'px':
      return px;
    case 'in':
      return inches;
    case 'cm':
      return inches * 2.54;
    case 'mm':
      return inches * 25.4;
  }
}

/** Pixels per metre, as written into PNG pHYs chunks. */
export function dpiToPixelsPerMetre(dpi: number): number {
  return Math.round(dpi / 0.0254);
}

export function pixelsPerMetreToDpi(ppm: number): number {
  return Math.round(ppm * 0.0254);
}

export interface Size {
  width: number;
  height: number;
}

/** Scale a size by a percentage (100 = unchanged). */
export function scaleByPercent(size: Size, percent: number): Size {
  const f = percent / 100;
  return {
    width: Math.max(1, Math.round(size.width * f)),
    height: Math.max(1, Math.round(size.height * f)),
  };
}

/**
 * Compute the target size when the user sets width and/or height with the
 * aspect ratio locked. Pass `undefined` for the dimension to derive.
 */
export function fitAspect(original: Size, width?: number, height?: number): Size {
  const ratio = original.width / original.height;
  if (width != null && height != null) return { width: Math.round(width), height: Math.round(height) };
  if (width != null) return { width: Math.round(width), height: Math.max(1, Math.round(width / ratio)) };
  if (height != null) return { width: Math.max(1, Math.round(height * ratio)), height: Math.round(height) };
  return { ...original };
}

export type FitMode = 'contain' | 'cover' | 'stretch';

export interface Placement {
  /** Canvas (output) size. */
  canvas: Size;
  /** Source crop rectangle. */
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** Destination rectangle on the canvas. */
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

/**
 * Where to draw `source` on a `target` canvas for the given fit mode.
 * - contain: whole image visible, padding added.
 * - cover: canvas filled, image cropped centrally.
 * - stretch: image distorted to fill.
 */
export function computePlacement(source: Size, target: Size, mode: FitMode): Placement {
  const canvas = {
    width: Math.max(1, Math.round(target.width)),
    height: Math.max(1, Math.round(target.height)),
  };
  if (mode === 'stretch') {
    return { canvas, sx: 0, sy: 0, sw: source.width, sh: source.height, dx: 0, dy: 0, dw: canvas.width, dh: canvas.height };
  }
  if (mode === 'contain') {
    const scale = Math.min(canvas.width / source.width, canvas.height / source.height);
    const dw = Math.round(source.width * scale);
    const dh = Math.round(source.height * scale);
    return {
      canvas,
      sx: 0,
      sy: 0,
      sw: source.width,
      sh: source.height,
      dx: Math.round((canvas.width - dw) / 2),
      dy: Math.round((canvas.height - dh) / 2),
      dw,
      dh,
    };
  }
  // cover: crop the source so that it exactly fills the canvas.
  const scale = Math.max(canvas.width / source.width, canvas.height / source.height);
  const sw = Math.round(canvas.width / scale);
  const sh = Math.round(canvas.height / scale);
  return {
    canvas,
    sx: Math.round((source.width - sw) / 2),
    sy: Math.round((source.height - sh) / 2),
    sw,
    sh,
    dx: 0,
    dy: 0,
    dw: canvas.width,
    dh: canvas.height,
  };
}

/** Apply "do not enlarge": clamp a requested size so neither side exceeds the original. */
export function noEnlarge(original: Size, requested: Size): Size {
  if (requested.width <= original.width && requested.height <= original.height) return requested;
  const scale = Math.min(original.width / requested.width, original.height / requested.height);
  return {
    width: Math.max(1, Math.round(requested.width * scale)),
    height: Math.max(1, Math.round(requested.height * scale)),
  };
}
