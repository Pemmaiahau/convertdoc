/**
 * Excel / CSV → PDF via SheetJS: each sheet becomes an HTML table, then either
 * the print path (vector) or html2canvas slicing (direct).
 */
import { PAGE_SIZES } from '../pdf/page-sizes';
import { canvasesToPdf, createRenderHost, printableDocument, printHtml, rasterise, sliceCanvas, type PageRaster } from './render-dom';
import { OfficeFileError, type ConvertProgress, type ConvertResult } from './types';

export interface SheetOptions {
  landscape: boolean;
  fitToWidth: boolean;
  gridlines: boolean;
  /** Sheet names to include; empty = all. */
  sheets: string[];
  scale: number;
  quality: number;
}

const TABLE_CSS = (gridlines: boolean) => `
body { font: 10pt/1.3 Arial, Helvetica, sans-serif; }
h2.sheet-name { font-size: 12pt; margin: 0 0 6pt; }
table { border-collapse: collapse; table-layout: auto; }
td, th { padding: 2pt 4pt; white-space: nowrap; vertical-align: top; ${gridlines ? 'border: 0.5pt solid #999;' : ''} }
.sheet { page-break-after: always; break-after: page; }
.sheet:last-child { page-break-after: auto; break-after: auto; }
`;

export async function readWorkbook(file: File) {
  const XLSX = await import('xlsx');
  try {
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true, dense: false });
    if (!wb.SheetNames.length) throw new OfficeFileError('The workbook has no sheets.', 'empty');
    return { XLSX, wb };
  } catch (err) {
    if (err instanceof OfficeFileError) throw err;
    const msg = err instanceof Error ? err.message : String(err);
    if (/password|encrypted/i.test(msg)) throw new OfficeFileError('This workbook is password-protected.', 'password');
    throw new OfficeFileError('The spreadsheet could not be read. It may be corrupted.', 'corrupted');
  }
}

export async function sheetsToHtml(file: File, opts: SheetOptions): Promise<{ html: string; count: number; names: string[] }> {
  const { XLSX, wb } = await readWorkbook(file);
  const names = wb.SheetNames.filter((n) => !opts.sheets.length || opts.sheets.includes(n));
  const parts = names.map((name) => {
    const ws = wb.Sheets[name]!;
    const table = XLSX.utils.sheet_to_html(ws, { editable: false, header: '', footer: '' });
    return `<section class="sheet"><h2 class="sheet-name">${escape(name)}</h2>${table}</section>`;
  });
  return { html: parts.join(''), count: names.length, names };
}

function escape(s: string) {
  return s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
}

export async function xlsxToPrint(file: File, opts: SheetOptions, onProgress: ConvertProgress): Promise<ConvertResult> {
  onProgress(10, 'read');
  const { html, count } = await sheetsToHtml(file, opts);
  const size = opts.landscape ? 'A4 landscape' : 'A4 portrait';
  const fit = opts.fitToWidth ? 'table { max-width: 100%; } td, th { white-space: normal; word-break: break-word; }' : '';
  const doc = printableDocument(file.name, TABLE_CSS(opts.gridlines) + fit, html, `@page { size: ${size}; margin: 12mm; }`);
  onProgress(60, 'print');
  await printHtml(doc);
  onProgress(100);
  return { blob: new Blob([doc], { type: 'text/html' }), ext: 'html', pages: count, html: doc, note: 'Print dialog opened – choose "Save as PDF"' };
}

export async function xlsxToPdfDirect(file: File, opts: SheetOptions, onProgress: ConvertProgress, signal?: AbortSignal): Promise<ConvertResult> {
  onProgress(5, 'read');
  const { XLSX, wb } = await readWorkbook(file);
  const names = wb.SheetNames.filter((n) => !opts.sheets.length || opts.sheets.includes(n));
  const base = PAGE_SIZES.a4;
  const pageW = opts.landscape ? base.height : base.width;
  const pageH = opts.landscape ? base.width : base.height;
  const marginPt = 36;
  const contentWPt = pageW - marginPt * 2;
  const contentHPt = pageH - marginPt * 2;
  const PT_TO_PX = 96 / 72;
  const host = createRenderHost();
  try {
    const style = document.createElement('style');
    style.textContent = TABLE_CSS(opts.gridlines);
    host.appendChild(style);
    const rasters: PageRaster[] = [];
    for (let i = 0; i < names.length; i++) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const name = names[i]!;
      const section = document.createElement('section');
      section.className = 'sheet';
      section.style.cssText = `display:inline-block;padding:0;background:#fff;`;
      section.innerHTML = `<h2 class="sheet-name">${escape(name)}</h2>${XLSX.utils.sheet_to_html(wb.Sheets[name]!, { editable: false, header: '', footer: '' })}`;
      host.appendChild(section);
      const naturalWpx = section.scrollWidth;
      const contentWpx = contentWPt * PT_TO_PX;
      // Scale the whole sheet to the content width when fitting (or when wider than the page).
      const fitScale = opts.fitToWidth || naturalWpx > contentWpx ? Math.min(1, contentWpx / naturalWpx) : 1;
      const canvas = await rasterise(section, opts.scale);
      // canvas px → pt on page: each canvas px = (1/scale) css px = (1/scale)*0.75 pt, times fitScale
      const pxToPt = (0.75 / opts.scale) * fitScale;
      const pageHeightCanvasPx = contentHPt / pxToPt;
      const slices = sliceCanvas(canvas, pageHeightCanvasPx);
      canvas.width = canvas.height = 0;
      for (const slice of slices) {
        // Compose the slice onto a full page canvas with margins so the PDF page is a standard size.
        const pageCanvas = document.createElement('canvas');
        const k = opts.scale; // canvas px per css px at 1pt=1.333px → use pt*scale*1.333
        pageCanvas.width = Math.round(pageW * PT_TO_PX * k);
        pageCanvas.height = Math.round(pageH * PT_TO_PX * k);
        const ctx = pageCanvas.getContext('2d')!;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
        const drawW = slice.width * fitScale;
        const drawH = slice.height * fitScale;
        ctx.drawImage(slice, marginPt * PT_TO_PX * k, marginPt * PT_TO_PX * k, drawW, drawH);
        rasters.push({ canvas: pageCanvas, widthPt: pageW, heightPt: pageH });
        slice.width = slice.height = 0;
      }
      section.remove();
      onProgress(10 + Math.round(((i + 1) / names.length) * 70), 'rasterise');
    }
    const blob = await canvasesToPdf(rasters, opts.quality / 100, (p) => onProgress(80 + Math.round(p * 0.2), 'pdf'));
    return { blob, ext: 'pdf', pages: rasters.length, note: `${names.length} sheet${names.length === 1 ? '' : 's'}, ${rasters.length} page${rasters.length === 1 ? '' : 's'}` };
  } finally {
    host.remove();
  }
}
