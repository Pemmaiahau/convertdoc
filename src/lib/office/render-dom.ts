/**
 * DOM helpers for the Office converters: a hidden render host, page
 * rasterisation with html2canvas → pdf-lib, and the iframe print path.
 */
import { PDFDocument } from 'pdf-lib';

const PX_TO_PT = 72 / 96;

/** Off-screen (but rendered) host so layout and html2canvas work. */
export function createRenderHost(widthPx?: number): HTMLDivElement {
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = `position:absolute;left:-100000px;top:0;${widthPx ? `width:${widthPx}px;` : ''}background:#fff;color:#000;`;
  document.body.appendChild(host);
  return host;
}

export async function waitForImages(root: HTMLElement): Promise<void> {
  const imgs = Array.from(root.querySelectorAll('img'));
  await Promise.all(
    imgs.map(
      (img) =>
        img.complete
          ? Promise.resolve()
          : new Promise<void>((resolve) => {
              img.addEventListener('load', () => resolve(), { once: true });
              img.addEventListener('error', () => resolve(), { once: true });
            }),
    ),
  );
  if (document.fonts?.ready) await document.fonts.ready;
}

export interface PageRaster {
  canvas: HTMLCanvasElement;
  /** Page size in points. */
  widthPt: number;
  heightPt: number;
}

/** Rasterise one element at `scale` with html2canvas. */
export async function rasterise(el: HTMLElement, scale = 2): Promise<HTMLCanvasElement> {
  const { default: html2canvas } = await import('html2canvas');
  return html2canvas(el, { scale, useCORS: true, backgroundColor: '#ffffff', logging: false, windowWidth: el.scrollWidth });
}

export function elementSizePt(el: HTMLElement): { widthPt: number; heightPt: number } {
  const r = el.getBoundingClientRect();
  return { widthPt: r.width * PX_TO_PT, heightPt: r.height * PX_TO_PT };
}

/** Build a PDF from page canvases (JPEG-compressed). */
export async function canvasesToPdf(pages: PageRaster[], quality = 0.85, onProgress?: (p: number) => void): Promise<Blob> {
  const doc = await PDFDocument.create();
  doc.setProducer('PixelFit');
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i]!;
    const blob = await new Promise<Blob>((res, rej) => p.canvas.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), 'image/jpeg', quality));
    const img = await doc.embedJpg(await blob.arrayBuffer());
    const page = doc.addPage([p.widthPt, p.heightPt]);
    page.drawImage(img, { x: 0, y: 0, width: p.widthPt, height: p.heightPt });
    p.canvas.width = p.canvas.height = 0;
    onProgress?.(Math.round(((i + 1) / pages.length) * 100));
  }
  return new Blob([(await doc.save({ useObjectStreams: true })) as unknown as BlobPart], { type: 'application/pdf' });
}

/**
 * Slice a tall canvas into page-sized chunks (for spreadsheets). `pageHeightPx`
 * is in canvas pixels; returns canvases of at most that height.
 */
export function sliceCanvas(src: HTMLCanvasElement, pageHeightPx: number): HTMLCanvasElement[] {
  const out: HTMLCanvasElement[] = [];
  const h = Math.max(1, Math.floor(pageHeightPx));
  for (let y = 0; y < src.height; y += h) {
    const c = document.createElement('canvas');
    c.width = src.width;
    c.height = Math.min(h, src.height - y);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(src, 0, y, src.width, c.height, 0, 0, src.width, c.height);
    out.push(c);
  }
  return out;
}

/**
 * Print an HTML document through a hidden iframe so the user can choose
 * "Save as PDF". Resolves once the print dialog has closed (or after a
 * timeout in browsers that do not block on print()).
 */
export async function printHtml(html: string): Promise<void> {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;opacity:0;border:0;pointer-events:none;';
  document.body.appendChild(iframe);
  try {
    const doc = iframe.contentDocument!;
    doc.open();
    doc.write(html);
    doc.close();
    await new Promise<void>((resolve) => {
      if (doc.readyState === 'complete') resolve();
      else iframe.addEventListener('load', () => resolve(), { once: true });
    });
    await waitForImages(doc.body);
    await new Promise((r) => setTimeout(r, 50));
    const win = iframe.contentWindow!;
    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (!done) {
          done = true;
          resolve();
        }
      };
      win.addEventListener('afterprint', finish, { once: true });
      win.focus();
      win.print();
      // Safari/Firefox resolve print() before the dialog closes; keep the frame a while.
      setTimeout(finish, 1500);
    });
  } finally {
    setTimeout(() => iframe.remove(), 60_000);
  }
}

/** Wrap body + styles into a printable standalone document. */
export function printableDocument(title: string, styles: string, body: string, pageCss = '@page { margin: 0; }'): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>${pageCss}
html,body{margin:0;padding:0;background:#fff;color:#000;-webkit-print-color-adjust:exact;print-color-adjust:exact}
${styles}</style></head><body>${body}</body></html>`;
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
