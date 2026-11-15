import type { RawImage } from './raw';

/**
 * Rasterise an SVG file to RGBA on the main thread. If the SVG has no
 * intrinsic size, 1024px on the long edge is used. Optional target size lets
 * the resize tool render crisp vectors directly at the output dimensions.
 */
export async function rasterizeSvg(file: Blob, target?: { width?: number; height?: number }): Promise<RawImage> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Could not render the SVG'));
      img.src = url;
    });
    let w = img.naturalWidth || 0;
    let h = img.naturalHeight || 0;
    if (!w || !h) {
      // Fall back to viewBox or a default size.
      const text = await file.text();
      const vb = /viewBox\s*=\s*"([^"]+)"/i.exec(text);
      if (vb) {
        const parts = vb[1]!.trim().split(/[\s,]+/).map(Number);
        w = parts[2] || 0;
        h = parts[3] || 0;
      }
      if (!w || !h) {
        w = 1024;
        h = 1024;
      }
    }
    if (target?.width || target?.height) {
      const ratio = w / h;
      if (target.width && target.height) {
        w = target.width;
        h = target.height;
      } else if (target.width) {
        w = target.width;
        h = Math.round(target.width / ratio);
      } else if (target.height) {
        h = target.height;
        w = Math.round(target.height * ratio);
      }
    }
    // Keep within a safe canvas budget (Safari ~16 MP).
    const maxPixels = 16_000_000;
    if (w * h > maxPixels) {
      const s = Math.sqrt(maxPixels / (w * h));
      w = Math.floor(w * s);
      h = Math.floor(h * s);
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w));
    canvas.height = Math.max(1, Math.round(h));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas is not available');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return { data: data.data, width: canvas.width, height: canvas.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}
