/**
 * PDF → Word (.docx): text mode rebuilds paragraphs from the pdf.js text
 * layer; image mode places each rendered page as a picture.
 */
import { openPdf, renderPage, canvasToBlob } from '../pdf/pdfjs';
import { layoutPage, type TextItem, type TextParagraph } from './text-layout';
import type { ConvertProgress, ConvertResult } from './types';

const PT_TO_DXA = 20; // twentieths of a point
const PT_TO_EMU = 12700;

async function docxLib() {
  return import('docx');
}

export async function pdfToDocxText(file: File, onProgress: ConvertProgress, signal?: AbortSignal): Promise<ConvertResult> {
  const docx = await docxLib();
  const doc = await openPdf(file);
  const sections: import('docx').ISectionOptions[] = [];
  let allText = '';
  for (let n = 1; n <= doc.numPages; n++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const page = await doc.getPage(n);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const items: TextItem[] = [];
    for (const it of content.items) {
      if (!('str' in it)) continue;
      const [a, b, , , e, f] = it.transform as number[];
      const size = Math.hypot(a!, b!) || 10;
      items.push({ str: it.str, x: e!, y: f!, width: it.width, size, fontName: (it as { fontName?: string }).fontName });
    }
    const paragraphs = layoutPage(items, viewport.width);
    allText += paragraphs.map((p) => p.text).join('\n') + '\n\n';
    const children = paragraphs.map((p) => toParagraph(docx, p));
    if (!children.length) children.push(new docx.Paragraph({ children: [new docx.TextRun({ text: '', size: 22 })] }));
    sections.push({
      properties: {
        page: {
          size: { width: Math.round(viewport.width * PT_TO_DXA), height: Math.round(viewport.height * PT_TO_DXA), orientation: viewport.width > viewport.height ? docx.PageOrientation.LANDSCAPE : docx.PageOrientation.PORTRAIT },
          margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 },
        },
      },
      children,
    });
    page.cleanup();
    onProgress(Math.round((n / doc.numPages) * 90), 'text');
  }
  const document = new docx.Document({ creator: 'PixelFit', title: file.name.replace(/\.pdf$/i, ''), sections });
  const blob = await docx.Packer.toBlob(document);
  onProgress(100);
  const empty = !allText.trim();
  return { blob, ext: 'docx', pages: doc.numPages, text: allText.trim(), note: empty ? 'No text layer found – try OCR first or use image mode' : `${doc.numPages} page${doc.numPages === 1 ? '' : 's'} (beta)` };
}

function toParagraph(docx: typeof import('docx'), p: TextParagraph) {
  const half = Math.round(Math.max(8, Math.min(48, p.size)) * 2); // half-points
  return new docx.Paragraph({
    heading: p.heading === 1 ? docx.HeadingLevel.HEADING_1 : p.heading === 2 ? docx.HeadingLevel.HEADING_2 : undefined,
    alignment: p.align === 'center' ? docx.AlignmentType.CENTER : docx.AlignmentType.LEFT,
    spacing: { after: 120 },
    children: [new docx.TextRun({ text: p.text, bold: p.bold || undefined, size: p.heading ? undefined : half })],
  });
}

export async function pdfToDocxImages(file: File, dpi: number, onProgress: ConvertProgress, signal?: AbortSignal): Promise<ConvertResult> {
  const docx = await docxLib();
  const doc = await openPdf(file);
  const sections: import('docx').ISectionOptions[] = [];
  const scale = Math.max(50, Math.min(300, dpi)) / 72;
  for (let n = 1; n <= doc.numPages; n++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const page = await doc.getPage(n);
    const viewport = page.getViewport({ scale: 1 });
    page.cleanup();
    const r = await renderPage(doc, n, scale);
    const blob = await canvasToBlob(r.canvas, 'image/jpeg', 0.85);
    r.canvas.width = r.canvas.height = 0;
    const data = new Uint8Array(await blob.arrayBuffer());
    const widthEmu = Math.round(viewport.width * PT_TO_EMU);
    const heightEmu = Math.round(viewport.height * PT_TO_EMU);
    sections.push({
      properties: {
        page: {
          size: { width: Math.round(viewport.width * PT_TO_DXA), height: Math.round(viewport.height * PT_TO_DXA), orientation: viewport.width > viewport.height ? docx.PageOrientation.LANDSCAPE : docx.PageOrientation.PORTRAIT },
          margin: { top: 0, bottom: 0, left: 0, right: 0 },
        },
      },
      children: [
        new docx.Paragraph({
          children: [new docx.ImageRun({ type: 'jpg', data, transformation: { width: Math.round(widthEmu / 9525), height: Math.round(heightEmu / 9525) } })],
        }),
      ],
    });
    onProgress(Math.round((n / doc.numPages) * 90), 'render');
  }
  const document = new docx.Document({ creator: 'PixelFit', title: file.name.replace(/\.pdf$/i, ''), sections });
  const blob = await docx.Packer.toBlob(document);
  onProgress(100);
  return { blob, ext: 'docx', pages: doc.numPages, note: `${doc.numPages} page image${doc.numPages === 1 ? '' : 's'} at ${dpi} DPI` };
}
