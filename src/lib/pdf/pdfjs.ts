/**
 * pdf.js rendering on the main thread (pdf.js parses in its own worker).
 * Used for thumbnails, page pickers and PDF → image export.
 */
import type { PDFDocumentProxy } from 'pdfjs-dist';

type PdfJs = typeof import('pdfjs-dist');
let lib: Promise<PdfJs> | undefined;

async function getPdfJs(): Promise<PdfJs> {
  lib ??= (async () => {
    const [pdfjs, { default: workerUrl }] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
    return pdfjs;
  })();
  return lib;
}

const docCache = new WeakMap<File, Promise<PDFDocumentProxy>>();

export async function openPdf(file: File, password?: string): Promise<PDFDocumentProxy> {
  if (password == null) {
    let p = docCache.get(file);
    if (!p) {
      p = load(file);
      docCache.set(file, p);
    }
    return p;
  }
  return load(file, password);
}

async function load(file: File, password?: string): Promise<PDFDocumentProxy> {
  const pdfjs = await getPdfJs();
  const data = new Uint8Array(await file.arrayBuffer());
  try {
    return await pdfjs.getDocument({ data, password, disableFontFace: false }).promise;
  } catch (err) {
    const name = (err as { name?: string })?.name;
    if (name === 'PasswordException') throw new Error('This PDF is password-protected.');
    throw new Error('The PDF could not be rendered. It may be corrupted.');
  }
}

export interface RenderedPage {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

/** Render a 1-based page at `scale` (1 = 72 DPI). */
export async function renderPage(doc: PDFDocumentProxy, pageNumber: number, scale: number, maxPixels = 24_000_000): Promise<RenderedPage> {
  const page = await doc.getPage(pageNumber);
  let viewport = page.getViewport({ scale });
  if (viewport.width * viewport.height > maxPixels) {
    const s = Math.sqrt(maxPixels / (viewport.width * viewport.height));
    viewport = page.getViewport({ scale: scale * s });
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Canvas not available');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport, canvas }).promise;
  page.cleanup();
  return { canvas, width: canvas.width, height: canvas.height };
}

/** Render a thumbnail whose longer side is `size` px. Returns a data URL (JPEG). */
export async function renderThumbnail(doc: PDFDocumentProxy, pageNumber: number, size = 160): Promise<string> {
  const page = await doc.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const scale = size / Math.max(base.width, base.height);
  const { canvas } = await renderPage(doc, pageNumber, scale);
  return canvas.toDataURL('image/jpeg', 0.7);
}

export function canvasToBlob(canvas: HTMLCanvasElement, type: 'image/jpeg' | 'image/png', quality = 0.9): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode the page image'))), type, quality);
  });
}

/** Render a page and return raw RGBA for the image worker. */
export async function renderPageRaw(doc: PDFDocumentProxy, pageNumber: number, scale: number) {
  const { canvas, width, height } = await renderPage(doc, pageNumber, scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const data = ctx.getImageData(0, 0, width, height);
  canvas.width = canvas.height = 0;
  return { data: data.data, width, height };
}
