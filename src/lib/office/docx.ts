/**
 * Word (.docx) → PDF via docx-preview.
 *  - vector: build a print document and open the print dialog.
 *  - direct: rasterise each rendered page with html2canvas → pdf-lib.
 */
import { canvasesToPdf, createRenderHost, elementSizePt, printableDocument, printHtml, rasterise, waitForImages, type PageRaster } from './render-dom';
import { OfficeFileError, type ConvertProgress, type ConvertResult } from './types';

const PRINT_CSS = `
.docx-wrapper { background: none !important; padding: 0 !important; display: block !important; }
.docx-wrapper > section.docx { box-shadow: none !important; margin: 0 !important; page-break-after: always; break-after: page; }
.docx-wrapper > section.docx:last-child { page-break-after: auto; break-after: auto; }
`;

async function renderDocx(file: File): Promise<{ host: HTMLDivElement; body: HTMLDivElement; styles: HTMLDivElement; pages: HTMLElement[] }> {
  const { renderAsync } = await import('docx-preview');
  const host = createRenderHost();
  const styles = document.createElement('div');
  const body = document.createElement('div');
  host.append(styles, body);
  try {
    await renderAsync(file, body, styles, {
      inWrapper: true,
      breakPages: true,
      ignoreWidth: false,
      ignoreHeight: false,
      ignoreFonts: false,
      renderHeaders: true,
      renderFooters: true,
      renderFootnotes: true,
      renderEndnotes: true,
      useBase64URL: true,
      experimental: true,
    });
  } catch (err) {
    host.remove();
    const msg = err instanceof Error ? err.message : String(err);
    if (/encrypted|password/i.test(msg)) throw new OfficeFileError('This document is password-protected.', 'password');
    throw new OfficeFileError('The document could not be rendered. It may be corrupted.', 'corrupted');
  }
  await waitForImages(body);
  const pages = Array.from(body.querySelectorAll<HTMLElement>('section.docx'));
  if (!pages.length) {
    host.remove();
    throw new OfficeFileError('The document has no pages.', 'empty');
  }
  return { host, body, styles, pages };
}

export async function docxToPdfDirect(file: File, scale: number, quality: number, onProgress: ConvertProgress, signal?: AbortSignal): Promise<ConvertResult> {
  onProgress(5, 'render');
  const { host, pages } = await renderDocx(file);
  try {
    const rasters: PageRaster[] = [];
    for (let i = 0; i < pages.length; i++) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const el = pages[i]!;
      const canvas = await rasterise(el, scale);
      rasters.push({ canvas, ...elementSizePt(el) });
      onProgress(10 + Math.round(((i + 1) / pages.length) * 70), 'rasterise');
    }
    const blob = await canvasesToPdf(rasters, quality / 100, (p) => onProgress(80 + Math.round(p * 0.2), 'pdf'));
    return { blob, ext: 'pdf', pages: pages.length, note: `${pages.length} page${pages.length === 1 ? '' : 's'} (image-based)` };
  } finally {
    host.remove();
  }
}

export async function docxToPrint(file: File, onProgress: ConvertProgress): Promise<ConvertResult> {
  onProgress(10, 'render');
  const { host, body, styles, pages } = await renderDocx(file);
  try {
    const html = printableDocument(file.name, styles.innerHTML.replace(/<\/?style[^>]*>/g, '') + PRINT_CSS, body.innerHTML);
    onProgress(60, 'print');
    await printHtml(html);
    onProgress(100);
    return { blob: new Blob([html], { type: 'text/html' }), ext: 'html', pages: pages.length, html, note: 'Print dialog opened – choose "Save as PDF"' };
  } finally {
    host.remove();
  }
}
