/** Page sizes in PDF points (1 pt = 1/72 in). */
export type PageSizeId = 'a4' | 'letter' | 'legal' | 'a3' | 'a5' | 'fit';
export type Orientation = 'portrait' | 'landscape' | 'auto';

export const PT_PER_MM = 72 / 25.4;
export const PT_PER_IN = 72;

export const PAGE_SIZES: Record<Exclude<PageSizeId, 'fit'>, { width: number; height: number; label: string }> = {
  a4: { width: 595.28, height: 841.89, label: 'A4 (210 × 297 mm)' },
  a3: { width: 841.89, height: 1190.55, label: 'A3 (297 × 420 mm)' },
  a5: { width: 419.53, height: 595.28, label: 'A5 (148 × 210 mm)' },
  letter: { width: 612, height: 792, label: 'Letter (8.5 × 11 in)' },
  legal: { width: 612, height: 1008, label: 'Legal (8.5 × 14 in)' },
};

export function mmToPt(mm: number): number {
  return mm * PT_PER_MM;
}

export function ptToMm(pt: number): number {
  return pt / PT_PER_MM;
}

/** Pixels at `dpi` → points. */
export function pxToPt(px: number, dpi: number): number {
  return (px / dpi) * 72;
}

/**
 * Resolve the page box for an image of `imgW×imgH` pixels.
 * 'fit' uses the image's own size at `dpi`; otherwise a named size with the
 * requested orientation ('auto' follows the image).
 */
export function resolvePage(size: PageSizeId, orientation: Orientation, imgW: number, imgH: number, dpi = 96): { width: number; height: number } {
  if (size === 'fit') return { width: pxToPt(imgW, dpi), height: pxToPt(imgH, dpi) };
  const base = PAGE_SIZES[size];
  const landscape = orientation === 'landscape' || (orientation === 'auto' && imgW > imgH);
  return landscape ? { width: base.height, height: base.width } : { width: base.width, height: base.height };
}

/** Fit a `w×h` box inside `maxW×maxH` keeping the ratio (contain) or covering it. */
export function fitBox(w: number, h: number, maxW: number, maxH: number, mode: 'contain' | 'cover' = 'contain'): { width: number; height: number } {
  const s = mode === 'contain' ? Math.min(maxW / w, maxH / h) : Math.max(maxW / w, maxH / h);
  return { width: w * s, height: h * s };
}

/** Cells of an N-up grid (1, 2, 4, 6, 9) inside a content box. */
export function gridCells(perPage: number, contentW: number, contentH: number, gap: number): { x: number; y: number; width: number; height: number }[] {
  const layouts: Record<number, [number, number]> = { 1: [1, 1], 2: [1, 2], 4: [2, 2], 6: [2, 3], 9: [3, 3] };
  const [cols, rows] = layouts[perPage] ?? [1, 1];
  // On a landscape content box, swap so 2-up sits side by side.
  const [c, r] = contentW > contentH && cols < rows ? [rows, cols] : [cols, rows];
  const cellW = (contentW - gap * (c - 1)) / c;
  const cellH = (contentH - gap * (r - 1)) / r;
  const cells: { x: number; y: number; width: number; height: number }[] = [];
  for (let row = 0; row < r; row++) {
    for (let col = 0; col < c; col++) {
      cells.push({ x: col * (cellW + gap), y: row * (cellH + gap), width: cellW, height: cellH });
    }
  }
  return cells;
}

/**
 * Map an image box given in *displayed* page coordinates (top-left origin,
 * after /Rotate) to the PDF user-space anchor and rotation pdf-lib needs so
 * the image appears upright. `pw`/`ph` are the unrotated page size.
 * Display = user space rotated clockwise by `rotation`; drawing the image
 * rotated counter-clockwise by the same angle cancels it out.
 */
export function displayBoxToUser(rotation: number, pw: number, ph: number, vx: number, vyTop: number, h: number): { x: number; y: number; rotate: number } {
  const r = ((rotation % 360) + 360) % 360;
  const vyBottom = vyTop + h; // image's visual bottom-left corner is its local origin
  switch (r) {
    case 90:
      return { x: vyBottom, y: vx, rotate: 90 };
    case 180:
      return { x: pw - vx, y: vyBottom, rotate: 180 };
    case 270:
      return { x: pw - vyBottom, y: ph - vx, rotate: 270 };
    default:
      return { x: vx, y: ph - vyBottom, rotate: 0 };
  }
}
